/** Minimal seat shape the quick-seat rule needs (PublicSeatState fits). */
export interface QuickSeatCandidate {
  isBot?: boolean;
  reservedForPlayerId?: string | null;
}

/**
 * Seat for the spectator's one-tap "Platz nehmen": seat 0 first (a spectator sees it at 6 o'clock, so the view does
 * not turn), then the first free seat, then the first bot seat that can be taken over. Null = no seat available.
 */
export function pickQuickSeat(seats: ReadonlyArray<QuickSeatCandidate | null>): number | null {
  const takeable = (s: QuickSeatCandidate | null) => s === null || (s.isBot && !s.reservedForPlayerId);
  if (seats.length > 0 && takeable(seats[0] ?? null)) return 0;
  const free = seats.findIndex((s) => s === null);
  if (free >= 0) return free;
  const bot = seats.findIndex((s) => s !== null && s.isBot && !s.reservedForPlayerId);
  return bot >= 0 ? bot : null;
}
