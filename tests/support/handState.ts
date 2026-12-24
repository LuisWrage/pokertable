import type { PublicSeatState, PublicTableState } from '../../shared/types/protocol';

/** Preflop at a table of four: the player on seat 0 holds 7d 7s, Aiko raised to 25, blinds 5 / 10. */
export const seatAt = (i: number, over: Partial<PublicSeatState> = {}): PublicSeatState => ({
  seatIndex: i, playerId: `p${i}`, name: ['Pia', 'Mara', 'Jonas', 'Aiko'][i]!, stack: 1000, currentBet: 0, totalCommitted: 0,
  status: 'active', isHost: i === 1, isConnected: true, hasCards: true, holeCards: i === 0 ? ['7D', '7S'] : null, ...over,
});

export const handState = (over: Partial<PublicTableState> = {}): PublicTableState => ({
  roomCode: 'CLUB-QA234', config: { smallBlind: 5, bigBlind: 10, maxSeats: 6 } as PublicTableState['config'], isPaused: false, handId: 'h1',
  actionSeq: 4, street: 'preflop', board: [], potTotal: 40, sidePots: [], dealerSeatIndex: 0, sbSeatIndex: 1, bbSeatIndex: 2,
  activeSeatIndex: 0, turnDeadlineTs: null, currentHighBet: 25, minRaiseTo: 40, ledger: [], lastHandLog: null, pendingRebuys: [],
  seats: [seatAt(0), seatAt(1, { currentBet: 5 }), seatAt(2, { currentBet: 10 }), seatAt(3, { currentBet: 25, lastActionLabel: 'Raise 25' })],
  ...over,
} as PublicTableState);

/** The same hand after its end; `handName` only at a showdown. */
export const handOver = (winner: number, handName?: string, over: Partial<PublicTableState> = {}): PublicTableState => handState({
  street: handName ? 'showdown' : 'preflop', activeSeatIndex: null, currentHighBet: 0, potTotal: 0,
  lastHandLog: {
    handId: 'h1', timestamp: 1, summary: '', sawFlop: !!handName, rakeCollected: 0, board: [], actions: [],
    winners: [{ playerId: `p${winner}`, name: seatAt(winner).name, amount: 40, ...(handName ? { handName } : {}) }],
  } as unknown as PublicTableState['lastHandLog'],
  ...over,
});
