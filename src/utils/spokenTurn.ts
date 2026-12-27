import type { PublicTableState } from '../../shared/types/protocol';
import { seatFlag } from '../components/table/seatFlag';

/**
 * What somebody who hears the table has to know after a move of another player: the bet that lies in front of them now, or
 * that they check or fold. Empty for the own seat and once the bets have gone into the pot.
 */
export function spokenMove(state: PublicTableState, mySeatIndex: number | null, moved: number | null, fmt: (chips: number) => string): string {
  const seat = moved === null || moved === mySeatIndex ? null : state.seats[moved];
  const flag = seat && seatFlag(seat);
  if (!seat || !flag) return '';
  if (flag.kind === 'fold' || flag.kind === 'check') return `${seat.name}: ${flag.text}`;
  if (seat.currentBet <= 0) return '';
  return `${seat.name}, ${flag.kind === 'allin' ? 'All-In, ' : ''}Einsatz ${fmt(seat.currentBet)}`;
}
