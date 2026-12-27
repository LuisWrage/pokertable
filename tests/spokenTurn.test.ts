import { describe, expect, it } from 'vitest';
import type { PublicSeatState, PublicTableState } from '../shared/types/protocol';
import { fmtAmount } from '../shared/utils/format';
import { spokenMove } from '../src/utils/spokenTurn';

const seat = (over: Partial<PublicSeatState>): PublicSeatState => ({
  seatIndex: 1, playerId: 'p1', name: 'Jonas', stack: 960, currentBet: 0, totalCommitted: 0, status: 'active',
  isHost: false, isConnected: true, hasCards: true, holeCards: null, ...over,
});
const said = (over: Partial<PublicSeatState>, moved: number | null = 1, me: number | null = 0) =>
  spokenMove({ seats: [seat({ seatIndex: 0, name: 'Mia', currentBet: 20 }), seat(over)] } as PublicTableState, me, moved, (n) => fmtAmount(n, 20, false));

describe('spokenMove', () => {
  it('names whoever moved and the bet that lies in front of them', () => {
    expect(said({ currentBet: 40, lastActionLabel: 'Raise 40' })).toBe('Jonas, Einsatz 40');
    expect(said({ currentBet: 1240, lastActionLabel: 'Call 1240' })).toBe('Jonas, Einsatz 1.240');
    expect(said({ currentBet: 1000, stack: 0, status: 'allin', lastActionLabel: 'All-In 1000' })).toBe('Jonas, All-In, Einsatz 1.000');
  });
  it('says check and fold without an amount', () => {
    expect(said({ currentBet: 20, lastActionLabel: 'Check' })).toBe('Jonas: Check');
    expect(said({ currentBet: 20, status: 'folded', lastActionLabel: 'Fold (Zeit)' })).toBe('Jonas: Fold (Zeit)');
  });
  it('is silent for the own seat, without a move and once the bets are in the pot', () => {
    expect(said({ lastActionLabel: 'Call 40', currentBet: 40 }, 1, 1)).toBe('');
    expect(said({ lastActionLabel: 'Call 40', currentBet: 40 }, null)).toBe('');
    expect(said({})).toBe('');
  });
});
