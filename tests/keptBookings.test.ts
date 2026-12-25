/** Bookings of finished hands: they survive an outage of the global database and a restart of the room. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Tally } from '../shared/challenges/seasonProgress';
import { D1SeasonBook } from '../worker/seasonBook';
import { addAccount } from './support/account';
import { sqliteD1, type FakeD1 } from './support/sqlite';

vi.mock('cloudflare:workers', () => ({ DurableObject: class {} }));
vi.mock('partyserver', () => ({
  Server: class {
    name = 'CASUAL-ABCDEFGH';
    constructor(public ctx: unknown, public env: unknown) {}
    getConnections = () => [];
  },
}));
const file = '../worker/index.ts';
const { Main } = await import(file);

const NOW = Date.parse('2026-12-24T18:00:00Z');
const PAIR: Tally = { hands: 1, lines: ['pair'], tasks: [] };

let db: FakeD1;
let kv: Map<string, unknown>;
let alarm: number | null;
let work: Promise<unknown>[];

/** The room after a restart: only what is stored is left. */
function start(name = 'CASUAL-ABCDEFGH') {
  const main = new Main({
    waitUntil: (p: Promise<unknown>) => void work.push(p),
    storage: {
      kv: {
        get: (k: string) => structuredClone(kv.get(k)),
        put: (k: string, v: unknown) => void kv.set(k, structuredClone(v)),
        delete: (k: string) => kv.delete(k),
        list: ({ prefix = '', limit = Infinity }: { prefix?: string; limit?: number }) => [...kv].filter(([k]) => k.startsWith(prefix)).slice(0, limit),
      },
      getAlarm: async () => alarm,
      setAlarm: async (at: number) => { alarm = at; },
      deleteAll: async () => kv.clear(),
    },
  }, { LEDGER_DB: db, ACCOUNTS: 'on' });
  main.name = name;
  return main;
}
/** Time passes until the alarm. */
async function ring(main: ReturnType<typeof start>): Promise<void> {
  vi.setSystemTime(alarm!);
  alarm = null;
  const done = main.onAlarm();
  await vi.advanceTimersByTimeAsync(60_000);
  await done;
}
const standing = () => new D1SeasonBook(db, []).standing('acc_a', NOW);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  db = sqliteD1();
  addAccount(db, 'acc_a');
  kv = new Map();
  alarm = null;
  work = [];
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('a hand that was won', () => {
  it('leaves nothing behind once it is counted', async () => {
    const booked = start().seasonBook().count('acc_a', 'h1', PAIR, NOW);
    expect(await booked).toMatchObject({ rp: 1 });
    await Promise.all(work);
    expect([...kv.keys()]).toEqual([]);
  });

  it('counts after a long outage and a restart, and only once', async () => {
    db.down = true;
    const booked = start().seasonBook().count('acc_a', 'h1', PAIR, NOW).catch(() => 'given up');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await booked).toBe('given up');
    const again = start();
    await ring(again); // still away
    expect([...kv.keys()]).toEqual(['booking:h1|acc_a']);
    db.down = false;
    await ring(again);
    expect((await standing()).rp).toBe(1);
    expect([...kv.keys()]).toEqual([]);
    await start().seasonBook().count('acc_a', 'h1', PAIR, NOW);
    expect((await standing()).rp).toBe(1);
  });

  it('does not hold up the table for long when many hands wait, and sends the oldest first', async () => {
    db.down = true;
    const main = start();
    const many = Array.from({ length: 30 }, (_, i) => main.seasonBook().count('acc_a', `h${99 - i}`, PAIR, NOW + i).catch(() => null));
    await vi.advanceTimersByTimeAsync(60_000);
    await Promise.all(many);
    const again = start();
    vi.setSystemTime(alarm!);
    alarm = null;
    let done = false;
    const rung = again.onAlarm().then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(alarm).not.toBeNull(); // set before the work begins: a table that is stopped in between wakes up again
    await vi.advanceTimersByTimeAsync(59_000);
    await rung;
    expect(done).toBe(true);
    db.down = false;
    await ring(again);
    expect(kv.size).toBe(0);
    const { booked } = await new D1SeasonBook(db, []).view('acc_a', NOW);
    expect(booked.at(-1)).toBe('h70');
  });

  it('survives a table that is closed while the database is away, and its rules stay', async () => {
    const main = start('CLUB-ABCDE');
    main.setupStore().save({ rules: 1 });
    db.down = true;
    void main.seasonBook().settle('acc_a', 's1', { rpDelta: 18, hands: 20, netBb: 36, early: false }, NOW).catch(() => {});
    await vi.advanceTimersByTimeAsync(60_000);
    db.down = false;
    const later = start('CLUB-ABCDE');
    await ring(later);
    expect((await standing()).rp).toBe(18);
    expect(kv.get('setup')).toEqual({ rules: 1 });
    while (Date.now() < NOW + 29 * 24 * 3_600_000) await ring(later); // nobody comes for a month
    expect(kv.size).toBe(0);
  });
});
