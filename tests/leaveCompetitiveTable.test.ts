import { describe, expect, it } from 'vitest';
import { exitTerms } from '../src/competitive/exitTerms';
import { readLeftTable } from '../src/competitive/leftTable';
import { getTier, rpRates } from '../shared/competitive/tiers';
import type { CompetitiveSessionSettlement, PublicSeatState, PublicTableState, ServerMessage } from '../shared/types/protocol';

const ROOM = 'COMP-BASALT-ABCDE';
const tier = getTier('basalt');

const settlement = (id: string, roomCode = ROOM): CompetitiveSessionSettlement => ({
  id, roomCode, tierId: 'basalt', reason: 'disconnect', buyInTotal: 1500, payoutChips: 900, netChips: -600, activeHandsPlayed: 4,
  requiredActiveHands: 18, commitmentFulfilled: false, escrowRp: -5, escrowForfeited: 0, rpDeduction: 10, rpDelta: -10, penaltyApplied: true,
  severity: 'warning_first', strikeCount: 1, newLockDurationMs: 0,
});
const profile = (booked: string[] = []) => ({
  openSession: { roomCode: ROOM, tierId: 'basalt' as const, buyIn: 1500, startedAt: 0 },
  bookedSettlements: booked,
});

function seat(over: Partial<PublicSeatState> = {}, comp: Partial<NonNullable<PublicSeatState['competitive']>> = {}): PublicSeatState {
  return {
    seatIndex: 0, playerId: 'me', name: 'Luis', stack: 1200, currentBet: 0, totalCommitted: 0, status: 'active', isHost: false, isConnected: true,
    hasCards: true, holeCards: null,
    competitive: {
      sessionBuyInTotal: 1500, sessionBestNetChips: 0, rpRates: rpRates(getTier('basalt'), 0), activeHandsPlayed: 4, requiredActiveHands: 18, commitmentFulfilled: false, escrowRp: 0, consecutiveTimeoutHands: 0,
      isAfk: false, canVoteKick: false, kickVotes: [], kickVotesNeeded: 0, afkGraceDeadlineAt: null, pendingAfkKick: false, ...comp,
    },
    ...over,
  };
}
function table(seats: Array<PublicSeatState | null>, over: Partial<PublicTableState> = {}): PublicTableState {
  return {
    roomCode: ROOM, isPaused: false, handId: 'h1', actionSeq: 1, street: 'flop', board: [], potTotal: 0, sidePots: [], dealerSeatIndex: 0, sbSeatIndex: 0,
    bbSeatIndex: 1, activeSeatIndex: 1, turnDeadlineTs: null, currentHighBet: 0, minRaiseTo: 0, ledger: [], lastHandLog: null, pendingRebuys: [],
    config: {} as PublicTableState['config'], seats, ...over,
  };
}
const others = [1, 2, 3].map((i) => seat({ seatIndex: i, playerId: `p${i}`, name: `P${i}` }));

describe('what a left table says about the open buy-in', () => {
  const read = (msg: ServerMessage, booked: string[] = []) => readLeftTable(msg, 'me', profile(booked));

  it('books only the settlement of the open session', () => {
    expect(read({ type: 'competitive:sessionSettled', settlement: settlement('a') })).toEqual({ kind: 'settled', settlement: settlement('a') });
    expect(read({ type: 'competitive:sessionSettled', settlement: settlement('a') }, ['a'])).toBeNull();
    expect(read({ type: 'competitive:sessionSettled', settlement: settlement('a', 'COMP-BASALT-ZZZZZ') })).toBeNull();
  });

  it('tells a seat that is still there from a table that knows nothing', () => {
    expect(read({ type: 'state:sync', state: table([seat(), ...others]) })).toEqual({ kind: 'seated' });
    expect(read({ type: 'state:sync', state: table([null, ...others]) })).toEqual({ kind: 'unknown' });
    expect(read({ type: 'error', code: 'SESSION_EXPIRED', message: '' })).toEqual({ kind: 'unknown' });
  });

  it('gives no answer to anything else, so no chips move', () => {
    expect(read({ type: 'session:auth', playerId: 'me', seatToken: 't' })).toBeNull();
    expect(read({ type: 'error', code: 'SERVER_BUSY', message: '' })).toBeNull();
  });
});

describe('what leaving a competitive table means right now', () => {
  it('pays the stack; chips of a live hand stay in the pot', () => {
    const t = exitTerms(table([seat({ stack: 1200, totalCommitted: 300 }), ...others]), 0, tier)!;
    expect(t).toMatchObject({ payout: 1200, leftInPot: 300, waitsForHand: false, penaltyFree: false });
  });

  it('has nothing in the pot between hands or after a fold', () => {
    const seats = [seat({ totalCommitted: 300 }), ...others];
    expect(exitTerms(table(seats, { street: 'showdown', activeSeatIndex: null }), 0, tier)!.leftInPot).toBe(0);
    expect(exitTerms(table([seat({ totalCommitted: 300, status: 'folded', hasCards: false }), ...others]), 0, tier)!.leftInPot).toBe(0);
  });

  it('waits for the hand when all-in: an empty stack is not a lost one', () => {
    const t = exitTerms(table([seat({ stack: 0, totalCommitted: 1500, status: 'allin' }), ...others]), 0, tier)!;
    expect(t).toMatchObject({ waitsForHand: true, leftInPot: 0, penaltyFree: false });
  });

  it('waits when the board runs out against an all-in', () => {
    const allIn = seat({ seatIndex: 1, playerId: 'p1', status: 'allin', stack: 0 });
    expect(exitTerms(table([seat({ totalCommitted: 800 }), allIn], { activeSeatIndex: null }), 0, tier)!.waitsForHand).toBe(true);
  });

  it('is free once the hands are played or the table has fewer than three active players', () => {
    expect(exitTerms(table([seat({}, { commitmentFulfilled: true }), ...others]), 0, tier)!.penaltyFree).toBe(true);
    expect(exitTerms(table([seat(), others[0], null, null]), 0, tier)!.penaltyFree).toBe(true);
  });

  it('shows the RP the server will book, with the best moment of the session', () => {
    expect(exitTerms(table([seat({ stack: 1500 }, { sessionBestNetChips: 2000 }), ...others]), 0, tier)!.rp).toBe(80);
  });
});
