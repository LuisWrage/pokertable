import type { PublicTableState } from '../../shared/types/protocol';
import { calculateSessionRpDelta, isPenaltyFreeExit } from '../../shared/competitive/competitiveEngine';
import type { CompetitiveTier } from '../../shared/competitive/tiers';

/** What leaving a competitive table right now means, by the server's own rules (`leave` in party/table/competitive.ts). */
export interface ExitTerms {
  /** Chips that go back to the bankroll. Chips already in the pot are not among them. */
  payout: number;
  /** Chips that stay in the pot, because leaving folds a live hand. */
  leftInPot: number;
  /** All-in, or the board is running out: the seat is settled when the hand ends. */
  waitsForHand: boolean;
  /** RP of the session with that payout, before a penalty. */
  rp: number;
  penaltyFree: boolean;
}

export function exitTerms(state: PublicTableState, seatIndex: number, tier: CompetitiveTier): ExitTerms | null {
  const seat = state.seats[seatIndex];
  if (!seat?.competitive) return null;
  const { sessionBuyInTotal, sessionBestNetChips, rpRates, commitmentFulfilled } = seat.competitive;
  const betting = state.street !== 'waiting' && state.street !== 'showdown';
  const canAct = state.seats.filter((s) => s?.status === 'active' && s.hasCards).length;
  const live = betting && seat.hasCards && (seat.status === 'active' || seat.status === 'allin');
  const waitsForHand = live && (seat.status === 'allin' || (state.activeSeatIndex === null && canAct <= 1));
  const activePlayersCount = state.seats.filter((s) => s && s.isConnected && s.status !== 'sitting_out' && !s.competitive?.isAfk).length;
  return {
    payout: seat.stack,
    leftInPot: live && !waitsForHand ? seat.totalCommitted : 0,
    waitsForHand,
    rp: calculateSessionRpDelta(seat.stack - sessionBuyInTotal, tier.bigBlind, rpRates, sessionBestNetChips),
    penaltyFree: isPenaltyFreeExit({ commitmentFulfilled, isBroke: seat.stack <= 0 && !waitsForHand, activePlayersCount }),
  };
}
