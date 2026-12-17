import { describe, expect, it } from 'vitest';
import { DEFAULT_MATCH_CONFIG, Matchmaker, WAITER_TTL_MS, type Bracket, type RoomPort } from '../party/matchmaking/matchmaker';

/** In-memory rooms: the room is the authority for its chairs. */
class FakeRooms {
  rooms = new Map<string, { seats: Array<'h' | 's' | null>; holds: Map<string, number>; refuse: Set<number> }>();
  log: string[] = [];
  room(code: string) {
    let r = this.rooms.get(code);
    if (!r) this.rooms.set(code, (r = { seats: Array(6).fill(null), holds: new Map(), refuse: new Set() }));
    return r;
  }
  hold(code: string, h: { reservationId: string; seatIndex: number }) {
    const r = this.room(code);
    if (r.seats[h.seatIndex] || [...r.holds.values()].includes(h.seatIndex) || r.refuse.has(h.seatIndex)) return false;
    r.holds.set(h.reservationId, h.seatIndex);
    this.log.push(`hold ${code} ${h.seatIndex}`);
    return true;
  }
  release(code: string, id: string) { this.room(code).holds.delete(id); this.log.push(`release ${code}`); }
  fill(code: string, count: number) {
    const r = this.room(code);
    let n = 0;
    for (let i = 0; i < 6 && n < count; i++) if (!r.seats[i] && ![...r.holds.values()].includes(i)) { r.seats[i] = 's'; n++; }
    this.log.push(`fill ${code} ${n}`);
    return n;
  }
  releaseSim(code: string) {
    const i = this.room(code).seats.indexOf('s');
    this.log.push(`releaseSim ${code} ${i}`);
    return i;
  }
  freeSeats(code: string) {
    const r = this.room(code);
    return r.seats.map((s, i) => (s || [...r.holds.values()].includes(i) ? -1 : i)).filter((i) => i >= 0);
  }
  /** The person of reservation `id` sits down. */
  seat(code: string, id: string) {
    const r = this.room(code);
    const i = r.holds.get(id)!;
    r.holds.delete(id);
    r.seats[i] = 'h';
  }
  report(code: string, handRunning = false) {
    const r = this.room(code);
    return { humans: r.seats.filter((s) => s === 'h').length, sims: r.seats.filter((s) => s === 's').length, humanRatings: [], handRunning };
  }
}

const practice: Bracket = { pool: 'practice', tierId: 'aizome' as Bracket['tierId'] };
const ranked: Bracket = { pool: 'ranked', tierId: 'aizome' as Bracket['tierId'] };

function setup() {
  const rooms = new FakeRooms();
  let now = 1_000_000;
  let n = 0;
  const port: RoomPort = {
    hold: async (c, h) => rooms.hold(c, h), release: async (c, id) => rooms.release(c, id),
    fill: async (c, n) => rooms.fill(c, n), releaseSim: async (c) => rooms.releaseSim(c), freeSeats: async (c) => rooms.freeSeats(c),
  };
  const mm = new Matchmaker(port, () => now, () => 0.5, (b) => `T${b.pool[0]}${++n}`);
  return { rooms, mm, advance: (ms: number) => { now += ms; }, at: () => now };
}

describe('matchmaking: seat reservations', () => {
  it('two parallel clients never get the same chair; repeated clicks return the same hold', async () => {
    const { mm } = setup();
    const a = await mm.request({ playerId: 'A', bracket: practice, rating: 1200, preference: 'existing' });
    const a2 = await mm.request({ playerId: 'A', bracket: practice, rating: 1200, preference: 'existing' });
    const b = await mm.request({ playerId: 'B', bracket: practice, rating: 1200, preference: 'existing' });
    expect(a.status).toBe('reserved');
    expect(a2).toEqual(a);
    if (a.status !== 'reserved' || b.status !== 'reserved') throw new Error();
    expect(b.roomCode).toBe(a.roomCode);
    expect(b.seatIndex).not.toBe(a.seatIndex);
  });

  it('a hold runs out exactly at its expiry and the chair goes to the next person', async () => {
    const { mm, rooms, advance } = setup();
    const a = await mm.request({ playerId: 'A', bracket: practice, rating: 1200, preference: 'existing' });
    if (a.status !== 'reserved') throw new Error();
    advance(DEFAULT_MATCH_CONFIG.holdMs - 1);
    expect(await mm.reservationOf('A')).not.toBeNull();
    advance(1);
    expect(await mm.reservationOf('A')).toBeNull();
    expect(rooms.log).toContain(`release ${a.roomCode}`);
    expect(await mm.confirm(a.roomCode, a.reservationId)).toBe(false);
  });

  it('skips a chair the room refuses (taken meanwhile) and cancels cleanly', async () => {
    const { mm, rooms } = setup();
    const a = await mm.request({ playerId: 'A', bracket: practice, rating: 1200, preference: 'existing' });
    if (a.status !== 'reserved') throw new Error();
    rooms.room(a.roomCode).refuse.add(1);
    const b = await mm.request({ playerId: 'B', bracket: practice, rating: 1200, preference: 'existing' });
    if (b.status !== 'reserved') throw new Error();
    expect(b).toMatchObject({ roomCode: a.roomCode, seatIndex: 2 });
    await mm.cancel('B');
    expect(rooms.freeSeats(a.roomCode)).toContain(2);
  });

  it('reconnect after confirm does not book a second chair', async () => {
    const { mm, rooms } = setup();
    const a = await mm.request({ playerId: 'A', bracket: practice, rating: 1200, preference: 'existing' });
    if (a.status !== 'reserved') throw new Error();
    rooms.seat(a.roomCode, a.reservationId);
    expect(await mm.confirm(a.roomCode, a.reservationId)).toBe(true);
    expect(await mm.confirm(a.roomCode, a.reservationId)).toBe(false);
    expect(rooms.room(a.roomCode).seats.filter((s) => s === 'h')).toHaveLength(1);
  });
});

describe('matchmaking: table control', () => {
  it('practice: fresh table gets its first opponents after 4–8 s, refills later, never past 5/6; ranked never', async () => {
    const { mm, rooms, advance } = setup();
    const a = await mm.request({ playerId: 'A', bracket: practice, rating: 1300, preference: 'fresh' });
    const r = await mm.request({ playerId: 'R', bracket: ranked, rating: 1300, preference: 'fresh' });
    if (a.status !== 'reserved' || r.status !== 'reserved') throw new Error();
    for (const x of [a, r]) { rooms.seat(x.roomCode, x.reservationId); await mm.confirm(x.roomCode, x.reservationId); }
    expect(mm.nextDueAt()).not.toBeNull();
    advance(3_999);
    await mm.tick();
    expect(rooms.log.some((l) => l.startsWith('fill'))).toBe(false);
    advance(4_001);
    await mm.tick();
    expect(rooms.log.filter((l) => l.startsWith(`fill ${a.roomCode}`))).toHaveLength(1);
    expect(rooms.log.some((l) => l.startsWith(`fill ${r.roomCode}`))).toBe(false);
    for (let k = 0; k < 10; k++) { await mm.report(a.roomCode, rooms.report(a.roomCode)); advance(30_000); await mm.tick(); }
    const filled = rooms.room(a.roomCode).seats.filter(Boolean).length;
    expect(filled).toBeLessThanOrEqual(DEFAULT_MATCH_CONFIG.target);
  });

  it('a person arriving during the fill delay reduces what is filled; no parallel fill timers', async () => {
    const { mm, rooms, advance } = setup();
    const a = await mm.request({ playerId: 'A', bracket: practice, rating: 1200, preference: 'fresh' });
    if (a.status !== 'reserved') throw new Error();
    rooms.seat(a.roomCode, a.reservationId); await mm.confirm(a.roomCode, a.reservationId);
    const due = mm.nextDueAt();
    await mm.report(a.roomCode, rooms.report(a.roomCode));
    expect(mm.nextDueAt()).toBe(due);
    // three more people join while the fill is pending
    for (const p of ['B', 'C', 'D']) {
      const x = await mm.request({ playerId: p, bracket: practice, rating: 1200, preference: 'existing' });
      if (x.status !== 'reserved') throw new Error();
      rooms.seat(x.roomCode, x.reservationId); await mm.confirm(x.roomCode, x.reservationId);
    }
    advance(25_000);
    await mm.tick();
    expect(rooms.log.some((l) => l.startsWith('fill'))).toBe(false); // 4 players > 3: nothing to fill
  });

  it('opens exactly one spare table from 85 % (5/6 alone = 83.33 % opens none)', async () => {
    const { mm, rooms } = setup();
    const ids: string[] = [];
    for (const p of ['A', 'B', 'C', 'D', 'E']) {
      const x = await mm.request({ playerId: p, bracket: ranked, rating: 1200, preference: 'existing' });
      if (x.status !== 'reserved') throw new Error();
      rooms.seat(x.roomCode, x.reservationId); await mm.confirm(x.roomCode, x.reservationId);
      ids.push(x.roomCode);
    }
    expect(new Set(ids).size).toBe(1);
    expect((await mm.list(ranked)).tables).toHaveLength(1);
    expect((await mm.list(ranked)).occupancyPct).toBeCloseTo(83.33, 1);
    const f = await mm.request({ playerId: 'F', bracket: ranked, rating: 1200, preference: 'existing' });
    if (f.status !== 'reserved') throw new Error();
    rooms.seat(f.roomCode, f.reservationId); await mm.confirm(f.roomCode, f.reservationId);
    expect((await mm.list(ranked)).tables).toHaveLength(2);
    await mm.report(ids[0]!, rooms.report(ids[0]!));
    await mm.report(ids[0]!, rooms.report(ids[0]!));
    expect((await mm.list(ranked)).tables).toHaveLength(2);
  });

  it('full practice table + waiting person: exactly one simulated opponent leaves after its hand', async () => {
    const { mm, rooms } = setup();
    const a = await mm.request({ playerId: 'A', bracket: practice, rating: 1200, preference: 'fresh' });
    if (a.status !== 'reserved') throw new Error();
    rooms.seat(a.roomCode, a.reservationId); await mm.confirm(a.roomCode, a.reservationId);
    rooms.fill(a.roomCode, 5);
    await mm.report(a.roomCode, rooms.report(a.roomCode, true));
    // the spare table opened at 100 %: fill it as well so nothing is free anywhere
    for (const t of (await mm.list(practice)).tables) if (t.roomCode !== a.roomCode) { rooms.fill(t.roomCode, 6); await mm.report(t.roomCode, { ...rooms.report(t.roomCode), humans: 1 }); }
    const w = await mm.request({ playerId: 'W', bracket: practice, rating: 1200, preference: 'existing' });
    const w2 = await mm.request({ playerId: 'W', bracket: practice, rating: 1200, preference: 'existing' });
    expect(w.status).toBe('waiting');
    expect(w2.status).toBe('waiting');
    expect(rooms.log.filter((l) => l.startsWith('releaseSim'))).toHaveLength(1);
    // The simulated opponent leaves after the hand; the room reports; the waiter gets that chair.
    const room = rooms.room(a.roomCode);
    room.seats[room.seats.indexOf('s')] = null;
    await mm.report(a.roomCode, rooms.report(a.roomCode, false));
    expect(await mm.reservationOf('W')).toMatchObject({ roomCode: a.roomCode });
  });

  it('a waiting person who stops asking (tab closed) loses the place in line; the freed chair stays open', async () => {
    const { mm, rooms, advance } = setup();
    const a = await mm.request({ playerId: 'A', bracket: practice, rating: 1200, preference: 'fresh' });
    if (a.status !== 'reserved') throw new Error();
    rooms.seat(a.roomCode, a.reservationId); await mm.confirm(a.roomCode, a.reservationId);
    rooms.fill(a.roomCode, 5);
    await mm.report(a.roomCode, rooms.report(a.roomCode, true));
    for (const t of (await mm.list(practice)).tables) if (t.roomCode !== a.roomCode) { rooms.fill(t.roomCode, 6); await mm.report(t.roomCode, { ...rooms.report(t.roomCode), humans: 1 }); }
    expect((await mm.request({ playerId: 'W', bracket: practice, rating: 1200, preference: 'existing' })).status).toBe('waiting');
    advance(WAITER_TTL_MS);
    expect(mm.waiting()).toHaveLength(1);
    await mm.tick();
    expect(mm.waiting()).toHaveLength(0);
    const room = rooms.room(a.roomCode);
    room.seats[room.seats.indexOf('s')] = null;
    await mm.report(a.roomCode, rooms.report(a.roomCode, false));
    expect(await mm.reservationOf('W')).toBeNull();
    expect((await mm.list(practice)).tables.find((t) => t.roomCode === a.roomCode)?.freeSeats).toBe(1);
  });

  it('lists free seats and an honest wait; an empty bracket offers a fresh table', async () => {
    const { mm } = setup();
    expect(await mm.list(ranked)).toMatchObject({ tables: [], freeSeats: 0, existingWaitMs: null, freshWaitMs: null });
    expect((await mm.list(practice)).freshWaitMs).toBe(8000);
    const a = await mm.request({ playerId: 'A', bracket: practice, rating: 1200, preference: 'existing' });
    expect(a.status).toBe('reserved');
    expect(await mm.list(practice)).toMatchObject({ freeSeats: 5, existingWaitMs: 0 });
  });

  it('does not sell an empty spare table as "bestehender Tisch"', async () => {
    const { mm } = setup();
    // A table the directory knows but where nobody sits (opened, then the person cancelled).
    const f = await mm.request({ playerId: 'F', bracket: practice, rating: 1200, preference: 'fresh' });
    expect(f.status).toBe('reserved');
    await mm.cancel('F');
    const l = await mm.list(practice);
    expect(l.tables).toHaveLength(1);
    expect(l).toMatchObject({ freeSeats: 0, existingWaitMs: 8000, freshWaitMs: 8000 });
  });

  it('prefers a table within ±150 of the own rating', async () => {
    const { mm, rooms } = setup();
    const lo = await mm.request({ playerId: 'L', bracket: ranked, rating: 1000, preference: 'fresh' });
    if (lo.status !== 'reserved') throw new Error();
    rooms.seat(lo.roomCode, lo.reservationId); await mm.confirm(lo.roomCode, lo.reservationId);
    const hi = await mm.request({ playerId: 'H', bracket: ranked, rating: 1600, preference: 'fresh' });
    if (hi.status !== 'reserved') throw new Error();
    rooms.seat(hi.roomCode, hi.reservationId); await mm.confirm(hi.roomCode, hi.reservationId);
    expect(hi.roomCode).not.toBe(lo.roomCode);
    const x = await mm.request({ playerId: 'X', bracket: ranked, rating: 1550, preference: 'existing' });
    expect(x).toMatchObject({ status: 'reserved', roomCode: hi.roomCode });
    const y = await mm.request({ playerId: 'Y', bracket: ranked, rating: 1050, preference: 'existing' });
    expect(y).toMatchObject({ status: 'reserved', roomCode: lo.roomCode });
  });

  it('restart: the empty directory re-learns tables from room reports and never double-books a chair still held in the room', async () => {
    const { mm, rooms } = setup();
    const a = await mm.request({ playerId: 'A', bracket: practice, rating: 1200, preference: 'fresh' });
    const b = await mm.request({ playerId: 'B', bracket: practice, rating: 1200, preference: 'existing' });
    if (a.status !== 'reserved' || b.status !== 'reserved') throw new Error();
    rooms.seat(a.roomCode, a.reservationId); // A sat down; B's hold is still valid inside the room
    const port: RoomPort = {
      hold: async (c, h) => rooms.hold(c, h), release: async (c, id) => rooms.release(c, id),
      fill: async (c, n) => rooms.fill(c, n), releaseSim: async (c) => rooms.releaseSim(c), freeSeats: async (c) => rooms.freeSeats(c),
    };
    const fresh = new Matchmaker(port, () => 2_000_000, () => 0.5, () => 'NEW');
    await fresh.report(a.roomCode, rooms.report(a.roomCode), practice);
    const c = await fresh.request({ playerId: 'C', bracket: practice, rating: 1200, preference: 'existing' });
    if (c.status !== 'reserved') throw new Error(JSON.stringify(c));
    expect(c.roomCode).toBe(a.roomCode);
    expect([a.seatIndex, b.seatIndex]).not.toContain(c.seatIndex);
  });
});
