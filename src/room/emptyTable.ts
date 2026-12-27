import type { PublicTableState } from '../../shared/types/protocol';

/** A table nobody has sat down at yet. */
export function emptyTable({ code, seats, smallBlind = 5, bigBlind = 10, stack = 1000 }: { code: string; seats: number; smallBlind?: number; bigBlind?: number; stack?: number }): PublicTableState {
  return {
    roomCode: code,
    config: { roomCode: code, mode: 'casual', maxSeats: seats, smallBlind, bigBlind, startingStack: stack, turnTimerSec: 25, allowRabbitHunt: false, fillEmptySeatsWithBots: false },
    isPaused: false, handId: '', actionSeq: 0, street: 'waiting', board: [], potTotal: 0, sidePots: [],
    dealerSeatIndex: -1, sbSeatIndex: -1, bbSeatIndex: -1, activeSeatIndex: null, turnDeadlineTs: null, currentHighBet: 0, minRaiseTo: 0,
    seats: Array.from({ length: seats }, () => null), ledger: [], lastHandLog: null, pendingRebuys: [],
  };
}
