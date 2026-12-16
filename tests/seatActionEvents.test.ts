import { describe, expect, it } from 'vitest';
import type { PublicSeatState, PublicTableState } from '../src/types/protocol';
import { diffSeatActions, netWin } from '../src/hooks/useSeatActionEvents';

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
  }) as PublicTableState;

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

describe('netWin (big "+N" for the winner)', () => {
  it('is the final stack minus the stack the seat started the hand with', () => {
    expect(netWin(300, 1000, 1240)).toBe(240);
  });
  it('falls back to the pot share when the hand was not net positive (split pot)', () => {
    expect(netWin(50, 1000, 990)).toBe(50);
    expect(netWin(50, 1000, 1000)).toBe(50);
  });
  it('falls back to the pot share without a known start stack', () => {
    expect(netWin(120, undefined, 1500)).toBe(120);
  });
});
