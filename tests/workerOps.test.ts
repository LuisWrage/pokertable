/** Local RPC boundary. Real worker handlers and PokerTable, no account, token or network. */
import { afterEach, expect, it, vi } from 'vitest';
import { JOIN } from './support/competitiveHarness';
import { sqliteD1, sqliteRoomStorage } from './support/sqlite';
import { bracketOfCode } from '../party/roomConfig';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('cloudflare:workers', () => ({ DurableObject: class {} }));
vi.mock('partyserver', () => ({
  getServerByName: rpc,
  Server: class {
    name = 'COMP-BASALT-MPABCDEF';
    constructor(
      public ctx: unknown,
      public env: unknown,
    ) {}
    getConnection() {
      return null;
    }
  },
}));
const file = '../worker/index.ts';
const { Main, default: worker } = await import(file);
const code = 'COMP-BASALT-MPABCDEF';
const key = 'x'.repeat(32);
const request = (secret?: string, action?: string) =>
  new Request('https://unit.invalid/ops/outbox/' + code, {
    headers: secret ? { Authorization: 'Bearer ' + secret } : {},
    method: action ? 'POST' : 'GET',
    body: action ? JSON.stringify({ action }) : undefined,
  });

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  rpc.mockReset();
});

it('auth before RPC, no operator token in logs', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  rpc.mockResolvedValue({ opsStatus: async () => ({ pending: 0, halted: [] }) });
  expect((await worker.fetch(request(key), {})).status).toBe(404);
  for (const secret of [undefined, 'y' + key.slice(1), key.slice(1) + 'y', key + 'z']) {
    expect((await worker.fetch(request(secret), { OPS_TOKEN: key })).status).toBe(401);
  }
  expect((await worker.fetch(request('short'), { OPS_TOKEN: 'short' })).status).toBe(401);
  expect(rpc).not.toHaveBeenCalled();
  expect((await worker.fetch(request(key), { OPS_TOKEN: key })).status).toBe(200);
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(log.mock.calls)).not.toContain(key);
});

it('wake must not report success when the alarm cannot be written', async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const err = vi.spyOn(console, 'error').mockImplementation(() => {});
  const setAlarm = vi.fn(async () => {
    throw Error('storage offline');
  });
  const work: Promise<unknown>[] = [];
  const main = new Main(
    {
      waitUntil: (p: Promise<unknown>) => work.push(p),
      storage: { ...sqliteRoomStorage(), getAlarm: async () => null, setAlarm },
    },
    { LEDGER_DB: sqliteD1() },
  );
  rpc.mockResolvedValue(main);
  try {
    const response = await worker.fetch(request(key, 'wake'), { OPS_TOKEN: key });
    await Promise.all(work);
    expect(setAlarm).toHaveBeenCalled();
    expect(JSON.stringify(err.mock.calls)).toContain('outbox_wake_failed');
    expect.soft(response.ok).toBe(false);
    expect(await response.json()).toMatchObject({ ok: false });
  } finally {
    main.poker?.table.dispose();
  }
});

it.each(['MP', 'MR'])(
  'cold %s room reports through the directory before any matchmaking RPC',
  async (prefix) => {
    const name = 'COMP-BASALT-' + prefix + 'ABCDEF';
    expect(bracketOfCode(name)?.pool).toBe(prefix === 'MP' ? 'practice' : 'ranked');
    const report = vi.fn(async () => {});
    const storage = sqliteRoomStorage();
    for (let restart = 0; restart < 2; restart++) {
      const main = new Main(
        { storage, waitUntil: () => {} },
        { MatchDirectory: { idFromName: () => 1, get: () => ({ report, confirmed: async () => {} }) } },
      );
      main.name = name;
      try {
        await main.onRequest(new Request('https://unit.invalid/parties/main/' + name));
        const table = main.poker.table;
        await table.connect('a', {});
        table.matchHold({ reservationId: 'r1', playerId: 'a', seatIndex: 0, expiresAt: Date.now() + 60_000 });
        await table.handleRaw(
          'a',
          JSON.stringify({ type: 'seat:join', name: 'Alice', seatIndex: 0, competitive: JOIN, matchReservationId: 'r1' }),
        );
        expect(report).toHaveBeenCalledWith(name, expect.objectContaining({ humans: 1, sims: 0 }));
      } finally {
        main.poker?.table.dispose();
        report.mockClear();
      }
    }
  },
);

it('transient report failure must not strand the sole practice player', async () => {
  vi.useFakeTimers();
  let rejected = false;
  const accepted: number[] = [];
  const stub = {
    confirmed: async () => {},
    report: async (_name: string, r: { humans: number }) => {
      if (r.humans === 1 && !rejected) {
        rejected = true;
        throw Error('directory restart');
      }
      accepted.push(r.humans);
    },
  };
  const main = new Main(
    { storage: sqliteRoomStorage(), waitUntil: (p: Promise<unknown>) => p.catch(() => {}) },
    { MatchDirectory: { idFromName: () => 1, get: () => stub } },
  );
  try {
    await main.onRequest(new Request('https://unit.invalid/parties/main/' + code));
    const table = main.poker.table;
    await table.connect('a', {});
    table.matchHold({ reservationId: 'r1', playerId: 'a', seatIndex: 0, expiresAt: Date.now() + 60_000 });
    await table.handleRaw(
      'a',
      JSON.stringify({ type: 'seat:join', name: 'Alice', seatIndex: 0, competitive: JOIN, matchReservationId: 'r1' }),
    );
    expect(rejected).toBe(true);
    await table.connect('watcher', {});
    await vi.advanceTimersByTimeAsync(60_000);
    expect(table.matchReport()).toMatchObject({ humans: 1, sims: 0 });
    expect(accepted).toContain(1);
  } finally {
    main.poker?.table.dispose();
  }
});
