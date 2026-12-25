import { useEffect, useState } from 'react';
import type { PublicSeatState, PublicTableState } from '../../shared/types/protocol';

/** The reserve is offered when the own turn is about to run out, not before. */
const OFFER_MS = 10_000;

/** True in the last seconds of the own turn while the time reserve of this visit is unspent. */
export function useTimeReserve(state: PublicTableState | null, me: PublicSeatState | null): boolean {
  const deadline = state && me && state.activeSeatIndex === me.seatIndex && !me.reserveUsed ? state.turnDeadlineTs : null;
  const [lateFor, setLateFor] = useState<number | null>(null);
  useEffect(() => {
    if (deadline === null) return;
    const wait = window.setTimeout(() => setLateFor(deadline), Math.max(0, deadline - Date.now() - OFFER_MS));
    return () => window.clearTimeout(wait);
  }, [deadline]);
  return deadline !== null && lateFor === deadline;
}
