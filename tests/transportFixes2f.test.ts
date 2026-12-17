/**
 * Claude's additional regression checks for the fixes of the Codex 2F review (R1, R2, R3, R4, R5, R6, R11, R12).
 * They cover the variants the review asked for beyond its own 14 counterexamples (tests/transportReview2f.test.ts).
 */
import { describe, expect, it, vi } from 'vitest';
import { competitiveHarness } from './support/competitiveHarness';
import { sqliteD1, sqliteRoomStorage, rows } from './support/sqlite';
import { diagnose, ingestHand } from '../party/persistence/ingest';
import { ledgerSender, runTransport } from '../party/persistence/transport';
import { migrateRoom, nextDelivery, outboxStatus, recordOutcome, settleHand, type SettleInput } from '../party/persistence/outbox';
import { CONTEXT_VERSION } from '../party/persistence/context';

const T = Date.UTC(2026, 11, 17);
function fixture() {
  const room = sqliteRoomStorage();
  migrateRoom(room, T);
  const db = sqliteD1();
  return { room, db, send: ledgerSender(db, 'room', () => {}) };
}
function hand(n: number, ids = ['A', 'B'], instanceId = 'room'): SettleInput {
  const results = ids.map((playerId, i) => {
    const startChips = 100000 + (i ? 1 : -1) * (n - 1);
    return { playerId, visitId: 'v' + playerId, startChips, committed: 1, returned: 0, endChips: startChips + (i ? 1 : -1), showdown: true };
  });
  return { instanceId, handId: 'h' + n, pool: 'practice', bigBlind: 10, startedMs: T + n * 100, settledMs: T + n * 100 + 10,
    results, awards: [{ potNo: 0, playerId: ids[1]!, chips: 2 }],
    stacks: Object.fromEntries(results.map(r => [r.playerId, r.endChips])) };
}
const withContext = (h: SettleInput, kinds: Record<string, 'human' | 'ai'> = {}): SettleInput => ({
  ...h,
  context: {
    v: CONTEXT_VERSION, instance: { roomCode: h.instanceId, tier: 'basalt', capacity: 6, openedMs: T },
    players: h.results.map(r => ({ id: r.playerId, kind: kinds[r.playerId] ?? 'human', name: r.playerId })),
    visits: h.results.map((r, i) => ({ id: r.visitId, playerId: r.playerId, seat: i, joinedMs: T, startChips: r.startChips })),
  },
});
const ledgerCounts = (db: ReturnType<typeof sqliteD1>) => rows(db.db, `SELECT
  (SELECT count(*) FROM hands) hands, (SELECT count(*) FROM players) players, (SELECT count(*) FROM visits) visits,
  (SELECT count(*) FROM table_instances) instances, (SELECT count(*) FROM seasons) seasons,
  (SELECT count(*) FROM visits WHERE exited_ms IS NOT NULL) closed`)[0];

describe('2F review fixes', () => {
  it('R1 variant: a valid payload of another hand swapped into the head is never sent', async () => {
    const { room, db, send } = fixture();
    settleHand(room, hand(1), T);
    settleHand(room, hand(2), T);
    const two = rows<{ payload: string }>(room.db, "SELECT payload FROM settlement_outbox WHERE seq = 2")[0]!.payload;
    room.sql.exec('UPDATE settlement_outbox SET payload = ? WHERE seq = 1', two);
    await runTransport(room, T, send);
    expect(rows(db.db, 'SELECT count(*) n FROM hands')).toEqual([{ n: 0 }]);
    expect(outboxStatus(room, T)).toMatchObject({ pending: 2, halted: [{ reason: 'review' }] });
    expect(outboxStatus(room, T).halted[0]!.detail).toMatch(/local integrity/);
  });

  it('R1 variant: a head without its room receipt halts instead of disappearing from the queue', async () => {
    const { room, send } = fixture();
    settleHand(room, hand(1), T);
    room.sql.exec('DELETE FROM room_settlements');
    const run = await runTransport(room, T, send);
    expect(run.sent).toBe(1);
    expect(outboxStatus(room, T).halted[0]!.detail).toMatch(/receipt missing/);
  });

  it('R2 variant: the losing delivery leaves instance, players, visits and seasons exactly as before', async () => {
    const { db } = fixture();
    const a = fixture().room, b = fixture().room;
    settleHand(a, withContext(hand(1)), T);
    settleHand(b, withContext(hand(1, ['C', 'D'])), T);
    expect(await ingestHand(db, nextDelivery(a, T)!)).toEqual({ status: 'applied' });
    const before = ledgerCounts(db);
    const lost = await ingestHand(db, nextDelivery(b, T)!);
    expect(lost.status).toBe('review');
    expect(ledgerCounts(db)).toEqual(before);
    expect(before).toMatchObject({ hands: 1, players: 2, visits: 2, closed: 0 });
  });

  it('R3 variant: an existing legacy visit keeps its seat; a full legacy table goes to review, nothing written', async () => {
    const { room, db, send } = fixture();
    const quiet = (n: number, ids: string[]): SettleInput => {
      const h = hand(n, ids);
      h.results.forEach(r => { r.startChips = 100000; r.committed = 0; r.endChips = 100000; });
      h.awards = [];
      h.stacks = Object.fromEntries(h.results.map(r => [r.playerId, r.endChips]));
      return h;
    };
    settleHand(room, quiet(1, ['A', 'B', 'C', 'D', 'E', 'F']), T);
    await runTransport(room, T, send);
    const seats = rows(db.db, 'SELECT player_id, seat FROM visits ORDER BY seat');
    expect(seats.map(s => s.player_id)).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
    // Hand 2 legacy row: all six known plus a seventh new visit would need a seventh seat.
    const two = quiet(2, ['A', 'B', 'C', 'D', 'E', 'F', 'G']);
    settleHand(room, two, T);
    const before = ledgerCounts(db);
    await runTransport(room, T, send);
    expect(outboxStatus(room, T).halted[0]).toMatchObject({ reason: 'review' });
    expect(outboxStatus(room, T).halted[0]!.detail).toMatch(/no free seat/);
    expect(ledgerCounts(db)).toEqual(before);
  });

  it('R4/R6 variants: bad entries inside context arrays and bad event arrays are review, never a retry', async () => {
    for (const ctx of [
      { players: [{ id: 'A', kind: 'robot', name: 'A' }, { id: 'B', kind: 'human', name: 'B' }] },
      { visits: [{ id: 'vA', playerId: 'A', seat: 0, joinedMs: T, startChips: 99999 }, { id: 'vB', playerId: 'B', seat: 0, joinedMs: T, startChips: 100001 }] },
      { visits: [{ id: 'vA', playerId: 'B', seat: 0, joinedMs: T, startChips: 99999 }, { id: 'vB', playerId: 'A', seat: 1, joinedMs: T, startChips: 100001 }] },
      { players: [{ id: 'A', kind: 'human', name: 'A' }] },
    ]) {
      const { room, db, send } = fixture();
      const base = withContext(hand(1));
      settleHand(room, { ...base, context: { ...base.context!, ...ctx } as never }, T);
      const run = await runTransport(room, T, send);
      expect(run.nextAlarmMs).toBeNull();
      expect(outboxStatus(room, T).halted[0]!.detail).toMatch(/invalid context/);
      expect(rows(db.db, 'SELECT count(*) n FROM players')).toEqual([{ n: 0 }]);
    }
    const { db } = fixture();
    for (const payload of ['[]', '{"v":1,"results":"x"}', '{"v":1,"eventId":1}', 'null']) {
      const { sha256Hex } = await import('../party/persistence/digest');
      expect((await ingestHand(db, { payload, digest: sha256Hex(payload), context: null })).status).toBe('review');
    }
  });

  it('R5 variant: a late error answer neither backs off nor overwrites an acknowledged row', () => {
    const { room } = fixture();
    settleHand(room, hand(1), T);
    const first = nextDelivery(room, T)!;
    expect(recordOutcome(room, first, { status: 'applied' }, T)).toBe(true);
    expect(recordOutcome(room, first, { status: 'error', error: 'late' }, T + 5)).toBe(false);
    expect(recordOutcome(room, first, { status: 'review', reason: 'late' }, T + 5)).toBe(false);
    expect(outboxStatus(room, T)).toMatchObject({ pending: 0, delivered: 1, halted: [], lastError: null });
  });

  it('R12: diagnose keeps fixed texts and schema identifiers only', () => {
    expect(diagnose('D1_ERROR: UNIQUE constraint failed: visits.instance_id, visits.seat: SQLITE_CONSTRAINT'))
      .toBe('constraint UNIQUE visits.instance_id,visits.seat');
    expect(diagnose('D1_ERROR: UNIQUE constraint failed: secret_marker_42')).toBe('constraint UNIQUE');
    expect(diagnose('D1_ERROR: ingest guard: chip chain: SQLITE_CONSTRAINT')).toBe('ingest guard: chip chain');
    expect(diagnose('D1_ERROR: Network connection lost. Name=Mallory')).toBe('d1 unavailable: network');
    expect(diagnose('D1_ERROR: something odd with Mallory')).toBe('d1 error (unclassified)');
  });
});

describe('Decision 1A: players from legacy rows are marked "Altbestand"', () => {
  it('marks legacy players, keeps them out of stats and person counts, and lets a real context confirm them', async () => {
    const { room, db, send } = fixture();
    settleHand(room, hand(1), T); // legacy row: context NULL
    await runTransport(room, T, send);
    expect(rows(db.db, 'SELECT player_id FROM legacy_players ORDER BY player_id')).toEqual([{ player_id: 'A' }, { player_id: 'B' }]);
    expect(rows(db.db, 'SELECT count(*) n FROM counted_players')).toEqual([{ n: 0 }]);
    expect(rows(db.db, 'SELECT count(*) n FROM hand_stats')).toEqual([{ n: 0 }]);
    expect(rows(db.db, 'SELECT count(*) n FROM lifetime_stats')).toEqual([{ n: 0 }]);
    // The room now sends a real context: B turns out to be a simulated opponent (same id, kind ai).
    settleHand(room, withContext(hand(2), { B: 'ai' }), T);
    await runTransport(room, T, send);
    expect(outboxStatus(room, T)).toMatchObject({ pending: 0, halted: [] });
    expect(rows(db.db, 'SELECT id, kind FROM players ORDER BY id')).toEqual([{ id: 'A', kind: 'human' }, { id: 'B', kind: 'ai' }]);
    expect(rows(db.db, 'SELECT count(*) n FROM legacy_players')).toEqual([{ n: 0 }]);
    expect(rows(db.db, 'SELECT player_id, hands FROM lifetime_stats ORDER BY player_id'))
      .toEqual([{ player_id: 'A', hands: 2 }, { player_id: 'B', hands: 2 }]);
  });

  it('a legacy row never re-marks a confirmed player, and a guessed kind never halts a later real context', async () => {
    const { room, db, send } = fixture();
    settleHand(room, withContext(hand(1), { B: 'ai' }), T);
    await runTransport(room, T, send);
    const other = fixture().room;
    // Another instance with an old row for the same ids (guessed human for B).
    const old = hand(1, ['A', 'B'], 'other');
    old.results.forEach(r => { r.visitId = 'other-' + r.visitId; });
    settleHand(other, old, T);
    await runTransport(other, T, send);
    expect(outboxStatus(other, T)).toMatchObject({ pending: 0, halted: [] });
    expect(rows(db.db, 'SELECT count(*) n FROM legacy_players')).toEqual([{ n: 0 }]);
    expect(rows(db.db, "SELECT kind FROM players WHERE id = 'B'")).toEqual([{ kind: 'ai' }]);
  });
});

describe('R11 variants: the pool of a matchmaker table is fixed by its code', () => {
  async function coldJoin(code: string, storage = fixture().room) {
    vi.useFakeTimers();
    const h = competitiveHarness({ roomCode: code, storage });
    await h.connect('a');
    await h.join('a', 'Ledger');
    await h.play(5000, 'a');
    return h;
  }

  it('practice code: no local sims before the matchmaker attaches; matchFill later settles as practice', async () => {
    const room = fixture().room;
    const h = await coldJoin('COMP-BASALT-MPABCDEF', room);
    try {
      expect(h.state('a').seats.filter(Boolean)).toHaveLength(1);
      h.table.attachMatchmaker({ pool: 'practice', confirmed: () => {}, report: () => {} });
      expect(await h.table.matchFill(2)).toBe(2);
      for (let i = 0; i < 400 && !nextDelivery(room, Date.now()); i++) await h.play(50, 'a');
      expect(JSON.parse(nextDelivery(room, Date.now())!.payload).pool).toBe('practice');
    } finally { h.table.dispose(); vi.useRealTimers(); }
  });

  it('ranked code: a contradicting matchmaker pool is refused and matchFill stays 0', async () => {
    const h = await coldJoin('COMP-BASALT-MRABCDEF');
    try {
      h.table.attachMatchmaker({ pool: 'practice', confirmed: () => {}, report: () => {} });
      expect(await h.table.matchFill(3)).toBe(0);
      expect(h.state('a').seats.filter(Boolean)).toHaveLength(1);
    } finally { h.table.dispose(); vi.useRealTimers(); }
  });

  it('ranked code after eviction: a fresh table object on the same storage still refuses sims', async () => {
    const room = fixture().room;
    const first = await coldJoin('COMP-BASALT-MRABCDEF', room);
    first.table.dispose();
    vi.useRealTimers();
    const again = await coldJoin('COMP-BASALT-MRABCDEF', room);
    try {
      expect(await again.table.matchFill(3)).toBe(0); // delayed RPC: no listener attached yet
      expect(again.state('a').seats.filter(Boolean)).toHaveLength(1);
      expect(nextDelivery(room, Date.now())).toBeNull();
    } finally { again.table.dispose(); vi.useRealTimers(); }
  });

  it('plain competitive code (no matchmaker) keeps its local arrivals and settles as practice', async () => {
    const room = fixture().room;
    const h = await coldJoin('COMP-BASALT-TR4NS', room);
    try {
      for (let i = 0; i < 400 && !nextDelivery(room, Date.now()); i++) await h.play(50, 'a');
      expect(JSON.parse(nextDelivery(room, Date.now())!.payload).pool).toBe('practice');
    } finally { h.table.dispose(); vi.useRealTimers(); }
  });
});
