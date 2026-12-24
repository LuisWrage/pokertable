import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REGULARS, generateBotName, isBotName, isRegularName } from '../party/botNames';
import { profileName } from '../party/botProfile';
import { RegularLeases } from '../party/matchmaking/regularLeases';
import { PokerTable } from '../party/pokerTable';
import type { RegularNameClient } from '../party/table/options';
import { createShuffledDeck } from '../src/engine/pokerEngine';
import { createSeededRng } from '../src/engine/botBrain';
import type { PublicTableState } from '../src/types/protocol';

const key = (s: string) => s.toLowerCase();

describe('generated bot names', () => {
  it('are random, varied, short, filtered and never a regular', () => {
    const rng = createSeededRng(11);
    const names = Array.from({ length: 5000 }, () => generateBotName(rng));
    // 5,000 draws: practically all distinct, so a random name is only ever seen now and then.
    const counts = new Map<string, number>();
    for (const n of names) counts.set(key(n), (counts.get(key(n)) ?? 0) + 1);
    expect(counts.size).toBeGreaterThan(4800);
    expect(Math.max(...counts.values())).toBeLessThanOrEqual(5);
    for (const n of names) {
      expect(n).toMatch(/^[A-Za-z0-9._]{3,18}$/);
      expect(isRegularName(n)).toBe(false);
      expect(n.toLowerCase()).not.toMatch(/nazi|fick|fuck|porn|sex|hure/);
    }
  });

  it('avoid taken names, even with a rng that never changes', () => {
    const used = new Set(['mina']);
    for (let n = 0; n < 200; n++) used.add(key(profileName(used, key, () => 0.2)));
    expect(used.size).toBe(201);
  });

  it('regular cast is unique, short and recognised as bot names', () => {
    expect(REGULARS.length).toBeGreaterThanOrEqual(80);
    expect(new Set(REGULARS.map(key)).size).toBe(REGULARS.length);
    for (const n of REGULARS) {
      expect(n.length).toBeLessThanOrEqual(18);
      expect(isBotName(n)).toBe(true);
    }
  });
});

describe('regular leases', () => {
  it('hand each regular to one room at a time, renew, release and expire', () => {
    const l = new RegularLeases(['Kenji', 'Hana', 'Ren'], {}, 1000);
    const rng = createSeededRng(3);
    const a = l.lease('A', 2, [], 0, rng);
    expect(a).toHaveLength(2);
    const b = l.lease('B', 3, [], 0, rng);
    expect(b).toHaveLength(1);
    expect(b[0]).not.toBe(a[0]);
    expect(b).not.toContain(a[1]);
    expect(l.renew('B', a, 10)).toEqual([]); // held by A
    expect(l.renew('A', a, 10)).toEqual(a);
    l.release('B', a); // B cannot release A's names
    expect(l.holder(a[0]!, 20)).toBe('A');
    l.release('A', [a[0]!]);
    expect(l.holder(a[0]!, 20)).toBeNull();
    expect(l.holder(a[1]!, 2000)).toBeNull(); // not renewed: expired
    expect(l.lease('C', 5, ['kenji'], 2000, rng)).not.toContain('Kenji');
  });

  it('come in the order they are asked for, and only those who have a turn', () => {
    const l = new RegularLeases(['Kenji', 'Hana', 'Mina', 'Sora']);
    const turn = (n: string) => ({ Kenji: 1, Hana: 0, Mina: null, Sora: 1 })[n] ?? null;
    expect(l.lease('A', 6, [], 0, () => 0, turn)).toEqual(['Hana', 'Kenji', 'Sora']);
    expect(l.lease('B', 6, [], 0, () => 0, turn)).toEqual([]);
  });

  it('go from a party to its table without being free in between', () => {
    const l = new RegularLeases(['Kenji']);
    expect(l.renew('PARTY-1', ['Kenji', 'mondfuchs_12'], 0)).toEqual(['Kenji', 'mondfuchs_12']);
    expect(l.handOver('Kenji', 'PARTY-2', 'A', 1)).toBe(false);
    expect(l.handOver('Kenji', 'PARTY-1', 'A', 1)).toBe(true);
    l.release('PARTY-1', ['Kenji', 'mondfuchs_12']);
    expect([l.holder('Kenji', 2), l.holder('mondfuchs_12', 2)]).toEqual(['A', null]);
  });

  it('survive a directory restart through the snapshot', () => {
    const l = new RegularLeases(['Kenji', 'Hana']);
    const [n] = l.lease('A', 1, [], 0, () => 0);
    const restored = new RegularLeases(['Kenji', 'Hana'], l.snapshot());
    expect(restored.holder(n!, 1)).toBe('A');
    expect(restored.lease('B', 2, [], 1, () => 0)).toEqual(['Kenji', 'Hana'].filter(x => x !== n));
  });
});

describe('public tables with regulars', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  function clientFor(room: string, l: RegularLeases): RegularNameClient {
    return {
      lease: async (count, exclude) => l.lease(room, count, exclude, Date.now(), Math.random),
      renew: async names => l.renew(room, names, Date.now()),
      release: names => l.release(room, names),
    };
  }

  function table(code: string, seed: number, l: RegularLeases) {
    const states = new Map<string, PublicTableState>();
    const t = new PokerTable({ roomCode: code, deckFactory: () => createShuffledDeck().sort(), botRng: createSeededRng(seed),
      timings: { botThinkMs: 40, botArrivalMs: 500, autoStartDelayMs: 50, showWindowMs: 200, showdownHoldMs: 200, runoutStepMs: 30 },
      transport: { send(id, msg) { if (msg.type === 'state:sync') states.set(id, structuredClone(msg.state)); } },
    });
    t.attachRegulars(clientFor(code, l));
    return { t, state: () => states.get('watch')! };
  }

  it('never seats the same regular at two tables at once and mixes in generated names', async () => {
    const l = new RegularLeases(REGULARS);
    const rooms = Array.from({ length: 12 }, (_, i) => table(`CASUAL-${String(i).padStart(8, '0')}`, i + 1, l));
    for (const r of rooms) { await r.t.prepareRegulars(); await r.t.connect('watch'); }
    await vi.advanceTimersByTimeAsync(20_000);
    const names = rooms.flatMap(r => r.state().seats.filter(Boolean).map(s => s!.name));
    const regulars = names.filter(isRegularName);
    expect(new Set(regulars.map(key)).size).toBe(regulars.length);
    expect(regulars.length).toBeGreaterThan(names.length / 2);
    expect(names.length - regulars.length).toBeGreaterThan(0);
    // Generated names as well: a friend with such a name must not look free while they sit somewhere.
    for (const r of rooms) for (const s of r.state().seats) if (s && !s.isExplicitBot) expect(l.holder(s.name, Date.now()), s.name).toBe(r.t.getRoomInfo().roomCode);
    rooms.forEach(r => r.t.dispose());
  });

  it('gives names back when nobody watches and lets a refused regular leave', async () => {
    const l = new RegularLeases(REGULARS);
    const a = table('CASUAL-AAAAAAAA', 5, l);
    await a.t.prepareRegulars();
    await a.t.connect('watch');
    const seated = a.state().seats.filter(s => s && isRegularName(s.name)).map(s => s!.name);
    expect(seated.length).toBeGreaterThan(0);
    await a.t.disconnect('watch');
    await vi.advanceTimersByTimeAsync(5 * 60_000 + 10);
    for (const n of seated) expect(l.holder(n, Date.now())).toBeNull();
    // Another room takes one of those names meanwhile; when someone returns to A, its regular leaves.
    const taken = seated[0]!;
    l.renew('CASUAL-BBBBBBBB', [taken], Date.now());
    await a.t.connect('watch');
    await a.t.prepareRegulars();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(a.state().seats.some(s => s?.name === taken)).toBe(false);
    a.t.dispose();
  });

  it('keeps explicit bots in private rooms on generated names', async () => {
    const l = new RegularLeases(REGULARS);
    const states = new Map<string, PublicTableState>();
    const t = new PokerTable({ roomCode: 'PRIV42', botRng: createSeededRng(2),
      transport: { send(id, msg) { if (msg.type === 'state:sync') states.set(id, structuredClone(msg.state)); } } });
    t.attachRegulars(clientFor('PRIV42', l));
    await t.prepareRegulars();
    expect(t.debugRegularPool()).toEqual([]);
    t.dispose();
  });
});
