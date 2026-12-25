import { describe, expect, it } from 'vitest';
import { diffSeatActions } from '../src/hooks/useSeatActionEvents';
import type { PublicSeatState, PublicTableState } from '../shared/types/protocol';
import { BOARD_DEAL_MS, BOARD_READ_MS, PAY_AFTER_MARK_MS, stageRunoutStart, stageShowdown, stageSnapshot } from '../src/utils/showdownStages';

const seat = (i: number, over: Partial<PublicSeatState> = {}): PublicSeatState => ({
  seatIndex: i, playerId: `p${i}`, name: i === 0 ? 'Hero' : 'Sora', stack: 1960, currentBet: 0, totalCommitted: 40,
  status: 'active', isHost: i === 1, isConnected: true, hasCards: true, holeCards: null, ...over,
});
const table = (over: Partial<PublicTableState>): PublicTableState => ({
  roomCode: 'T', config: { smallBlind: 10, bigBlind: 20 } as PublicTableState['config'], isPaused: false, handId: 'h1',
  actionSeq: 9, street: 'river', board: ['3C', 'JH', '6S', '5S', 'KC'], potTotal: 60, sidePots: [], dealerSeatIndex: 0,
  sbSeatIndex: 0, bbSeatIndex: 1, activeSeatIndex: 0, turnDeadlineTs: 1, currentHighBet: 20, minRaiseTo: 40,
  seats: [], ledger: [], lastHandLog: null, pendingRebuys: [], ...over,
});

// River: Sora bet 20, the hero (8d 7h) is on the clock.
const before = table({
  seats: [seat(0, { stack: 1980, holeCards: ['8D', '7H'], lastActionLabel: 'Check' }), seat(1, { currentBet: 20, lastActionLabel: 'Bet 20' })],
});
// The server's single result snapshot: call, showdown, Sora paid.
const result = table({
  actionSeq: 10, street: 'showdown', potTotal: 0, activeSeatIndex: null, turnDeadlineTs: null, currentHighBet: 0, showWindowHandId: 'h1',
  seats: [
    seat(0, { stack: 1960, holeCards: ['8D', '7H'], lastActionLabel: 'Hoch', revealSeq: 1 }),
    seat(1, { stack: 2040, holeCards: ['3H', 'KS'], lastActionLabel: '2 Paar', revealSeq: 1 }),
  ],
  lastHandLog: { handId: 'h1', timestamp: 1, summary: '', sawFlop: true, rakeCollected: 0, winners: [{ playerId: 'p1', name: 'Sora', amount: 80, handName: 'Two Pair' }], board: ['3C', 'JH', '6S', '5S', 'KC'], actions: [] },
});

describe('showdown in phases (one server snapshot, four views)', () => {
  const stages = stageShowdown(before, result, 0)!;

  it('plays action, reveal, mark, paid in this order and ends with the untouched snapshot', () => {
    expect(stages.map((s) => s.phase)).toEqual(['action', 'reveal', 'mark', 'paid']);
    for (let i = 1; i < stages.length; i++) expect(stages[i].atMs).toBeGreaterThan(stages[i - 1].atMs);
    expect(stages[3].state).toBe(result);
    expect(stages[3].atMs - stages[2].atMs).toBe(PAY_AFTER_MARK_MS);
  });

  it('action: the closing call and the sweep, but no cards, no hand names, no winner, no payout', () => {
    const a = stages[0].state;
    expect(a.lastHandLog).toBeNull();
    expect(a.seats[1]!.holeCards).toBeNull();
    expect(a.seats[1]!.lastActionLabel).toBe('Bet 20');
    expect(a.seats.map((s) => s!.stack)).toEqual([1960, 1960]);
    expect(a.potTotal).toBe(80);
    expect(a.showWindowHandId ?? null).toBeNull();
    const kinds = diffSeatActions(before, a).map((e) => `${e.kind}:${e.seatIndex}`);
    expect(kinds).toContain('call:0');
    expect(kinds.filter((k) => k.startsWith('collect'))).toHaveLength(2);
    expect(kinds.some((k) => k.startsWith('win'))).toBe(false);
  });

  it('reveal: hands and hand names, still no winner and no payout; it waits for the sweep', () => {
    const r = stages[1].state;
    expect(r.street).toBe('showdown');
    expect(r.seats[1]!.holeCards).toEqual(['3H', 'KS']);
    expect(r.seats[1]!.lastActionLabel).toBe('2 Paar');
    expect(r.lastHandLog).toBeNull();
    expect(r.seats[1]!.stack).toBe(1960);
    expect(stages[1].atMs).toBeGreaterThanOrEqual(600);
    expect(diffSeatActions(stages[0].state, r)).toEqual([]);
  });

  it('a tournament keeps its result to itself until the chips are paid', () => {
    const over = { level: 0, nextLevelAt: null, field: 2, places: [], over: true };
    const running = { ...over, over: false };
    const out = { ...result, tournament: over, seats: [seat(0, { stack: 0, place: 2 }), result.seats[1]] };
    const views = stageShowdown({ ...before, tournament: running }, out, 0)!;
    expect(views.map((v) => [v.state.tournament?.over, v.state.seats[0]?.place])).toEqual([[false, undefined], [false, undefined], [false, undefined], [true, 2]]);
  });

  it('mark: the winner is known and the pot share starts, the stack is paid one view later', () => {
    const m = stages[2].state;
    expect(m.lastHandLog?.winners[0].name).toBe('Sora');
    expect(m.seats[1]!.stack).toBe(1960);
    const wins = diffSeatActions(stages[1].state, m).filter((e) => e.kind === 'win');
    expect(wins).toHaveLength(1);
    expect(wins[0]).toMatchObject({ seatIndex: 1, amount: 80 });
    expect(diffSeatActions(m, result)).toEqual([]);
  });

  it('is not staged without a showdown, on a first snapshot, for another hand or twice', () => {
    expect(stageShowdown(null, result, 0)).toBeNull();
    expect(stageShowdown(result, result, 0)).toBeNull();
    expect(stageShowdown({ ...before, handId: 'h0' }, result, 0)).toBeNull();
    const foldWin = { ...result, seats: [result.seats[0], { ...result.seats[1]!, holeCards: null }] };
    expect(stageShowdown(before, foldWin, 0)).toBeNull();
  });

  it('a spectator sees the same phases', () => {
    expect(stageShowdown(before, result, null)?.map((s) => s.phase)).toEqual(['action', 'reveal', 'mark', 'paid']);
  });
});

// All-in before the flop: Sora shoved 2.000, the hero is on the clock.
const shove = table({
  street: 'preflop', board: [], potTotal: 2020, currentHighBet: 2000, actionSeq: 3,
  seats: [seat(0, { stack: 1980, currentBet: 20, holeCards: ['8D', '7H'], lastActionLabel: 'Call' }), seat(1, { stack: 0, currentBet: 2000, status: 'allin', lastActionLabel: 'All-In 2000' })],
});
// The call: bets cleared, both hands tabled, nobody left to act; the board follows.
const open = table({
  street: 'preflop', board: [], potTotal: 4000, currentHighBet: 0, actionSeq: 4, activeSeatIndex: null, turnDeadlineTs: null,
  seats: [
    seat(0, { stack: 0, status: 'allin', holeCards: ['8D', '7H'], shownCardIndices: [0, 1], revealSeq: 1, lastActionLabel: 'Call 2000' }),
    seat(1, { stack: 0, status: 'allin', holeCards: ['3H', 'KS'], shownCardIndices: [0, 1], revealSeq: 1, lastActionLabel: 'All-In 2000' }),
  ],
});
const turn = { ...open, street: 'turn', board: ['3C', 'JH', '6S', '5S'], actionSeq: 6 } as PublicTableState;
// The last runout snapshot: river card, showdown, hand names, winner and payout at once.
const runoutEnd = table({
  street: 'showdown', board: ['3C', 'JH', '6S', '5S', 'KC'], potTotal: 0, currentHighBet: 0, actionSeq: 7, activeSeatIndex: null, turnDeadlineTs: null, showWindowHandId: 'h1',
  seats: [
    seat(0, { stack: 0, status: 'allin', holeCards: ['8D', '7H'], shownCardIndices: [0, 1], revealSeq: 1, lastActionLabel: 'Hoch' }),
    seat(1, { stack: 4000, status: 'allin', holeCards: ['3H', 'KS'], shownCardIndices: [0, 1], revealSeq: 1, lastActionLabel: '2 Paar' }),
  ],
  lastHandLog: { handId: 'h1', timestamp: 1, summary: '', sawFlop: true, rakeCollected: 0, winners: [{ playerId: 'p1', name: 'Sora', amount: 4000, handName: 'Two Pair' }], board: ['3C', 'JH', '6S', '5S', 'KC'], actions: [] },
});

describe('all-in runout', () => {
  it('start: first the call and the sweep with closed hands, then the hands turn once', () => {
    const st = stageRunoutStart(shove, open, 0)!;
    expect(st.map((s) => s.phase)).toEqual(['action', 'reveal']);
    const a = st[0].state;
    expect(a.seats[1]!.holeCards).toBeNull();
    expect(a.seats[1]!.revealSeq).toBeUndefined();
    expect(a.seats[0]!.shownCardIndices).toBeUndefined();
    expect(a.seats[0]!.lastActionLabel).toBe('Call 2000');
    expect(a.potTotal).toBe(4000);
    expect(st[1].state).toBe(open);
    expect(st[1].atMs).toBeGreaterThan(0);
    // The reveal counter moves exactly once over both views.
    expect(st[1].state.seats[1]!.revealSeq).toBe(1);
    expect(diffSeatActions(a, open)).toEqual([]);
  });

  it('a street of the runout is never staged (the cards already lie open)', () => {
    expect(stageSnapshot(open, { ...open, street: 'flop', board: ['3C', 'JH', '6S'], actionSeq: 5 }, 0)).toBeNull();
    expect(stageSnapshot(open, open, 0)).toBeNull();
  });

  it('end: the river lands and is read, then the win is marked, then paid; no reveal view, no second throw', () => {
    const st = stageSnapshot(turn, runoutEnd, 0)!;
    expect(st.map((s) => s.phase)).toEqual(['action', 'mark', 'paid']);
    const a = st[0].state;
    expect(a.board).toHaveLength(5);
    expect(a.street).toBe('turn');
    expect(a.lastHandLog).toBeNull();
    expect(a.seats[1]!.lastActionLabel).toBe('All-In 2000');
    expect(a.seats[1]!.stack).toBe(0);
    expect(st.every((s) => s.state.seats[1]!.revealSeq === 1 && s.state.seats[0]!.revealSeq === 1)).toBe(true);
    expect(st.every((s) => JSON.stringify(s.state.seats[1]!.holeCards) === JSON.stringify(['3H', 'KS']))).toBe(true);
    expect(st[1].atMs).toBeGreaterThanOrEqual(BOARD_DEAL_MS + BOARD_READ_MS);
    expect(st[1].state.seats[1]!.stack).toBe(0);
    expect(st[1].state.lastHandLog?.winners[0].amount).toBe(4000);
    expect(st[2].state).toBe(runoutEnd);
  });

  it('a call that ends the betting on the river keeps the four showdown views', () => {
    expect(stageSnapshot(before, result, 0)?.map((s) => s.phase)).toEqual(['action', 'reveal', 'mark', 'paid']);
  });
});

describe('uncalled return at the start of a runout', () => {
  // Sora shoved 4.000 into the hero's 2.000 (hero called all-in). The server returned 2.000 with the closing call.
  const deepShove = table({
    street: 'preflop', board: [], potTotal: 4020, currentHighBet: 4000, actionSeq: 3,
    seats: [seat(0, { stack: 1980, currentBet: 20, holeCards: ['8D', '7H'] }), seat(1, { stack: 0, currentBet: 4000, status: 'allin', lastActionLabel: 'All-In 4000' })],
  });
  const closed = table({
    street: 'preflop', board: [], potTotal: 4000, currentHighBet: 0, actionSeq: 4, activeSeatIndex: null, turnDeadlineTs: null,
    uncalledReturn: { handId: 'h1', playerId: 'p1', seatIndex: 1, amount: 2000 },
    seats: [
      seat(0, { stack: 0, status: 'allin', holeCards: ['8D', '7H'], shownCardIndices: [0, 1], revealSeq: 1, lastActionLabel: 'Call 1980' }),
      seat(1, { stack: 2000, status: 'allin', holeCards: ['3H', 'KS'], shownCardIndices: [0, 1], revealSeq: 1, lastActionLabel: 'All-In 4000' }),
    ],
  });

  it('holds the returned chips off the stack until the flight has landed, then shows them once', () => {
    const st = stageRunoutStart(deepShove, closed, 0)!;
    expect(st.map((s) => s.phase)).toEqual(['action', 'reveal']);
    expect(st[0].state.seats[1]!.stack).toBe(0);
    const ret = diffSeatActions(deepShove, st[0].state).find((e) => e.kind === 'return')!;
    expect(ret).toMatchObject({ amount: 2000, seatIndex: 1 });
    expect(st[1].atMs).toBeGreaterThanOrEqual(Math.round((ret.delay + 0.42) * 1000));
    expect(st[1].state.seats[1]!.stack).toBe(2000);
    expect(diffSeatActions(st[0].state, st[1].state).some((e) => e.kind === 'return')).toBe(false);
  });
});
