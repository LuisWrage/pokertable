import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PokerTable } from '../party/pokerTable';
import { Matchmaker, type Bracket, type RoomPort } from '../party/matchmaking/matchmaker';
import { randomFrom } from '../shared/utils/seededRandom';
import { createShuffledDeck } from '../shared/engine/pokerEngine';
import type { ClientMessage, CompetitiveJoinInfo, PublicTableState, ServerMessage } from '../shared/types/protocol';

const JOIN: CompetitiveJoinInfo = { buyIn: 1500, strikesInLast24h: 0, currentRp: 1200 };
const practice: Bracket = { pool: 'practice', tierId: 'basalt' };
const ranked: Bracket = { pool: 'ranked', tierId: 'basalt' };

/** Matchmaker + real rooms in one process, wired like the Durable Objects (port = RPC, listener = report back). */
function world() {
  const inbox = new Map<string, ServerMessage[]>();
  const rooms = new Map<string, PokerTable>();
  let n = 0;
  const port: RoomPort = {
    hold: async (code, h) => room(code).matchHold(h),
    release: async (code, id) => room(code).matchRelease(id),
    fill: async (code, count) => room(code).matchFill(count),
    releaseSim: async (code) => room(code).matchReleaseSim(),
    freeSeats: async (code) => room(code).matchFreeSeats(),
  };
  const mm = new Matchmaker(port, () => Date.now(), randomFrom(5), (b) => `COMP-${b.tierId.toUpperCase()}-${b.pool === 'ranked' ? 'R' : 'P'}${String(++n).padStart(4, '0')}`);
  const pools = new Map<string, Bracket['pool']>();
  function room(code: string): PokerTable {
    let t = rooms.get(code);
    if (t) return t;
    const pool = code.includes('-R') ? 'ranked' : 'practice';
    pools.set(code, pool);
    t = new PokerTable({
      roomCode: code,
      deckFactory: createShuffledDeck,
      botRng: randomFrom(rooms.size + 3),
      timings: { botThinkMs: 20, autoStartDelayMs: 100, showWindowMs: 200, showdownHoldMs: 200, runoutStepMs: 50 },
      transport: { send(connId, msg) { const l = inbox.get(connId) ?? []; l.push(JSON.parse(JSON.stringify(msg))); inbox.set(connId, l); } },
      match: { pool, confirmed: (id) => void mm.confirm(code, id), report: (r) => void mm.report(code, r) },
    });
    rooms.set(code, t);
    return t;
  }
  const w = {
    mm, rooms, room,
    msgs: (c: string) => inbox.get(c) ?? [],
    errors: (c: string) => w.msgs(c).flatMap((m) => (m.type === 'error' ? [m.code] : [])),
    state(c: string): PublicTableState {
      const s = w.msgs(c).filter((m) => m.type === 'state:sync');
      const last = s[s.length - 1];
      if (!last || last.type !== 'state:sync') throw new Error('no state ' + c);
      return last.state;
    },
    async join(code: string, conn: string, name: string, matchReservationId?: string) {
      const t = room(code);
      await t.connect(conn, {});
      const msg: ClientMessage = { type: 'seat:join', seatIndex: 0, name, competitive: JOIN, ...(matchReservationId ? { matchReservationId } : {}) };
      await t.handleRaw(conn, JSON.stringify(msg));
      await t.idle();
    },
    seatOf(code: string, name: string) {
      return w.room(code).viewFor(null).seats.find((s) => s?.name === name)?.seatIndex ?? null;
    },
    async tick(ms: number) {
      await vi.advanceTimersByTimeAsync(ms);
      for (const t of rooms.values()) await t.idle();
      await mm.tick();
      for (const t of rooms.values()) await t.idle();
    },
  };
  return w;
}

describe('matchmaking with real rooms', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1_800_000_000_000); });
  afterEach(() => { vi.useRealTimers(); });

  it('concurrent requests get different chairs and both people sit exactly there', async () => {
    const w = world();
    const [a, b] = await Promise.all([
      w.mm.request({ playerId: 'A', bracket: practice, rating: 1200, preference: 'fresh' }),
      w.mm.request({ playerId: 'B', bracket: practice, rating: 1200, preference: 'existing' }),
    ]);
    if (a.status !== 'reserved' || b.status !== 'reserved') throw new Error(JSON.stringify([a, b]));
    expect(b.roomCode).toBe(a.roomCode);
    expect(b.seatIndex).not.toBe(a.seatIndex);
    await w.join(a.roomCode, 'ca', 'Anna', a.reservationId);
    await w.join(b.roomCode, 'cb', 'Ben', b.reservationId);
    expect(w.seatOf(a.roomCode, 'Anna')).toBe(a.seatIndex);
    expect(w.seatOf(a.roomCode, 'Ben')).toBe(b.seatIndex);
    expect(await w.mm.reservationOf('A')).toBeNull();
  });

  it('a held chair stays free for its holder; a stranger sits elsewhere; an expired hold is refused', async () => {
    const w = world();
    const a = await w.mm.request({ playerId: 'A', bracket: practice, rating: 1200, preference: 'fresh' });
    if (a.status !== 'reserved') throw new Error();
    await w.join(a.roomCode, 'cx', 'Xaver');
    expect(w.seatOf(a.roomCode, 'Xaver')).not.toBe(a.seatIndex);
    await w.join(a.roomCode, 'cy', 'Yuki', 'mm-forged');
    expect(w.errors('cy')).toContain('RESERVATION_EXPIRED');
    await w.tick(31_000);
    await w.join(a.roomCode, 'ca', 'Anna', a.reservationId);
    expect(w.errors('ca')).toContain('RESERVATION_EXPIRED');
    expect(w.seatOf(a.roomCode, 'Anna')).toBeNull();
  });

  it('practice: the matchmaker fills a fresh table (one chair stays free) and a hand starts with the person', async () => {
    const w = world();
    const a = await w.mm.request({ playerId: 'A', bracket: practice, rating: 1200, preference: 'fresh' });
    if (a.status !== 'reserved') throw new Error();
    await w.join(a.roomCode, 'ca', 'Anna', a.reservationId);
    for (let i = 0; i < 12; i++) await w.tick(2_000);
    const s = w.room(a.roomCode).viewFor(null);
    const sims = w.room(a.roomCode).debugServerState().seats.filter((x) => x?.isBot).length;
    expect(sims).toBeGreaterThanOrEqual(1);
    expect(s.seats.filter(Boolean).length).toBeLessThanOrEqual(5);
    expect(s.handId).not.toBe('');
  });

  it('ranked: never a simulated opponent, the second person gets the existing table', async () => {
    const w = world();
    const a = await w.mm.request({ playerId: 'A', bracket: ranked, rating: 1200, preference: 'fresh' });
    if (a.status !== 'reserved') throw new Error();
    await w.join(a.roomCode, 'ca', 'Anna', a.reservationId);
    await w.tick(30_000);
    expect(w.room(a.roomCode).debugServerState().seats.filter((x) => x?.isBot)).toHaveLength(0);
    const b = await w.mm.request({ playerId: 'B', bracket: ranked, rating: 1250, preference: 'existing' });
    expect(b).toMatchObject({ status: 'reserved', roomCode: a.roomCode });
  });

  it('full table + waiting person: one simulated opponent leaves after its hand and the chair goes to the waiter', async () => {
    const w = world();
    const a = await w.mm.request({ playerId: 'A', bracket: practice, rating: 1200, preference: 'fresh' });
    if (a.status !== 'reserved') throw new Error();
    await w.join(a.roomCode, 'ca', 'Anna', a.reservationId);
    await w.room(a.roomCode).matchFill(5); // test setup: target 5/6 is the most the system fills
    const b = await w.mm.request({ playerId: 'B', bracket: practice, rating: 1200, preference: 'existing' });
    if (b.status !== 'reserved') throw new Error(JSON.stringify(b));
    await w.join(b.roomCode, 'cb', 'Ben', b.reservationId);
    expect(w.room(a.roomCode).viewFor(null).seats.filter(Boolean)).toHaveLength(6);
    const c = await w.mm.request({ playerId: 'C', bracket: practice, rating: 1200, preference: 'existing' });
    expect(c).toMatchObject({ status: 'waiting', roomCode: a.roomCode });
    const again = await w.mm.request({ playerId: 'C', bracket: practice, rating: 1200, preference: 'existing' });
    expect(again.status === 'waiting' || again.status === 'reserved').toBe(true);
    let res = await w.mm.reservationOf('C');
    for (let i = 0; i < 60 && !res; i++) { await w.tick(1_000); res = await w.mm.reservationOf('C'); }
    expect(res).toMatchObject({ roomCode: a.roomCode });
    expect(w.room(a.roomCode).debugServerState().seats.filter((x) => x?.isBot)).toHaveLength(3);
  });

  it('a friend who looks on gets no chair, sees no cards and keeps no table going', async () => {
    const w = world();
    const a = await w.mm.request({ playerId: 'A', bracket: practice, rating: 1200, preference: 'fresh' });
    if (a.status !== 'reserved') throw new Error();
    const table = w.room(a.roomCode);
    await w.join(a.roomCode, 'ca', 'Anna', a.reservationId);
    await table.matchFill(3);
    await table.connect('cw', {});
    const dealt = () => w.state('ca').seats.filter((s) => s?.holeCards);
    for (let i = 0; i < 40 && !dealt().length; i++) await w.tick(100);
    const seen = w.state('cw').seats.filter(Boolean);
    expect(seen).toHaveLength(4);
    expect(dealt()).toHaveLength(1);
    expect(seen.filter((s) => s?.holeCards)).toHaveLength(0);
    await w.join(a.roomCode, 'cw', 'Wanda');
    expect(w.errors('cw')).toEqual(['COMPETITIVE_JOIN_REQUIRED']);
    expect(w.seatOf(a.roomCode, 'Wanda')).toBeNull();
    await table.handleRaw('ca', JSON.stringify({ type: 'seat:leave' }));
    await w.tick(60_000);
    expect(w.state('cw').seats.filter(Boolean)).toHaveLength(0);
  });
});
