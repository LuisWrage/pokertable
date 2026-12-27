import { describe, expect, it } from 'vitest';
import type { PublicSeatState, PublicTableState } from '../shared/types/protocol';
import { diffSeatActions } from '../src/hooks/useSeatActionEvents';

const seat = (i: number, over: Partial<PublicSeatState> = {}): PublicSeatState => ({
  seatIndex: i,
  playerId: `p${i}`,
  name: `P${i}`,
  stack: 1000,
  currentBet: 0,
  totalCommitted: 20,
  status: 'active',
  isHost: i === 0,
  isConnected: true,
  hasCards: true,
  holeCards: null,
  ...over,
});

const table = (over: Partial<PublicTableState>): PublicTableState =>
  ({
    roomCode: 'CLUB-TEST1',
    config: { roomCode: 'CLUB-TEST1', mode: 'casual', maxSeats: 3, smallBlind: 10, bigBlind: 20, startingStack: 1000, turnTimerSec: 10, allowRabbitHunt: false, fillEmptySeatsWithBots: false },
    isPaused: false,
    handId: 'h1',
    actionSeq: 5,
    street: 'flop',
    board: ['2C', '7D', '9H'],
    potTotal: 60,
    sidePots: [],
    dealerSeatIndex: 0,
    sbSeatIndex: 1,
    bbSeatIndex: 2,
    activeSeatIndex: 1,
    turnDeadlineTs: null,
    currentHighBet: 0,
    minRaiseTo: 20,
    seats: [seat(0), seat(1), seat(2)],
    ledger: [],
    lastHandLog: null,
    pendingRebuys: [],
    ...over,
  });

describe('client signal for server turn timeouts', () => {
  it('"Check (Zeit)" becomes a check event (blue check flash + checkKnock)', () => {
    const prev = table({});
    const next = table({ actionSeq: 6, activeSeatIndex: 2, seats: [seat(0), seat(1, { lastActionLabel: 'Check (Zeit)' }), seat(2)] });
    const ev = diffSeatActions(prev, next);
    expect(ev).toEqual([expect.objectContaining({ kind: 'check', seatIndex: 1, amount: 0 })]);
  });

  it('"Fold (Zeit)" becomes a fold event (muck + foldSlide)', () => {
    const prev = table({ currentHighBet: 40, seats: [seat(0, { currentBet: 40 }), seat(1), seat(2, { currentBet: 40 })] });
    const next = table({
      actionSeq: 6,
      activeSeatIndex: null,
      currentHighBet: 40,
      seats: [seat(0, { currentBet: 40 }), seat(1, { status: 'folded', lastActionLabel: 'Fold (Zeit)' }), seat(2, { currentBet: 40 })],
    });
    const ev = diffSeatActions(prev, next);
    expect(ev[0]).toEqual(expect.objectContaining({ kind: 'fold', seatIndex: 1 }));
  });
});

describe('showdown identity and signed amounts', () => {
  const end = (net: number) => table({ street: 'showdown', lastHandLog: {
    handId: 'h1', timestamp: 0, summary: '', sawFlop: true, rakeCollected: 0, board: [], actions: [],
    winners: [30, 50].map(amount => ({ playerId: 'p2', name: 'P2', amount })),
    winnerNet: { p2: net },
  } });
  it.each([40, 0, -10])('uses net %i even before payout, combining shares by player', net => {
    const result = end(net);
    const wins = diffSeatActions(table({}), result).filter(e => e.kind === 'win');
    expect(wins).toEqual([expect.objectContaining({ playerId: 'p2', seatIndex: 2, amount: 80, net })]);
    expect(diffSeatActions(result, result)).toEqual([]);
  });
  it('ignores a stale log or missing recipient', () => {
    const result = end(40);
    result.seats[2] = seat(2, { playerId: 'replacement' });
    expect(diffSeatActions(table({}), result).some(e => e.kind === 'win')).toBe(false);
    const stale = end(40);
    stale.lastHandLog!.handId = 'older';
    expect(diffSeatActions(table({}), stale).some(e => e.kind === 'win')).toBe(false);
  });
});

describe('the stack of the winner while the pot is on its way', () => {
  const log = { handId: 'h1', winners: [{ playerId: 'p0', amount: 300, handName: 'Flush' }] } as unknown as PublicTableState['lastHandLog'];
  const before = table({ activeSeatIndex: null, potTotal: 300, seats: [seat(0, { stack: 850 }), null, seat(2, { stack: 850 })] });
  const win = (stack: number) => diffSeatActions(before, table({ activeSeatIndex: null, potTotal: 300, lastHandLog: log, seats: [seat(0, { stack }), null, seat(2, { stack: 850 })] })).find((e) => e.kind === 'win');
  it('is the old one, whether the pot is booked with the result or only after it', () => {
    expect(win(1150)?.stackBefore).toBe(850);
    expect(win(850)?.stackBefore).toBe(850);
  });
});

describe('uncalled return when betting closes', () => {
  // Deep (seat 0) shoved 4000, Short (seat 2) called all-in for 1000. The server already handed 3000 back.
  const shove = table({
    street: 'preflop', board: [], potTotal: 5000, currentHighBet: 4000, activeSeatIndex: 2,
    seats: [seat(0, { stack: 0, currentBet: 4000, lastActionLabel: 'All-In 4000' }), null, seat(2, { stack: 1000, currentBet: 0 })],
  });
  const closed = table({
    street: 'preflop', board: [], potTotal: 2000, currentHighBet: 0, activeSeatIndex: null, actionSeq: 6,
    seats: [seat(0, { stack: 3000, currentBet: 0, lastActionLabel: 'All-In 4000' }), null, seat(2, { stack: 0, currentBet: 0, lastActionLabel: 'Call 1000' })],
    uncalledReturn: { handId: 'h1', playerId: 'p0', seatIndex: 0, amount: 3000 },
  });

  it('flies the 3000 back once, after the sweep, and never as a win', () => {
    const ev = diffSeatActions(shove, closed);
    const ret = ev.filter((e) => e.kind === 'return');
    expect(ret).toEqual([expect.objectContaining({ seatIndex: 0, playerId: 'p0', amount: 3000, stackBefore: 0, handId: 'h1' })]);
    const lastCollect = Math.max(...ev.filter((e) => e.kind === 'collect').map((e) => e.delay));
    expect(ret[0].delay).toBeGreaterThan(lastCollect);
    expect(ev.some((e) => e.kind === 'win')).toBe(false);
    // Later snapshots of the same hand do not replay it.
    expect(diffSeatActions(closed, { ...closed, street: 'flop', board: ['2C', '7D', '9H'], actionSeq: 7 }).some((e) => e.kind === 'return')).toBe(false);
  });

  it('ignores a return of another hand or a seat that changed hands', () => {
    expect(diffSeatActions(shove, { ...closed, uncalledReturn: { ...closed.uncalledReturn!, handId: 'old' } }).some((e) => e.kind === 'return')).toBe(false);
    const swapped = { ...closed, seats: [seat(0, { playerId: 'other', stack: 3000 }), null, closed.seats[2]!] };
    expect(diffSeatActions(shove, swapped).some((e) => e.kind === 'return')).toBe(false);
  });
});
