import type { PlannedEvening } from '../../shared/evening/types';
import type { PublicSeatState, PublicTableState } from '../../shared/types/protocol';
import { emptyTable } from '../room/emptyTable';

/** The table as it will look when everybody has come: whoever said yes has a stool, you sit in front. */
export function plannedTable({ id, coming, host, seats, sb, bb, stack }: PlannedEvening, you: string | null): PublicTableState {
  const others = coming.filter((n) => n !== you);
  const stool = (seatIndex: number, name: string): PublicSeatState => ({
    seatIndex, playerId: `guest-${seatIndex}`, name, stack, currentBet: 0, totalCommitted: 0, status: 'active',
    isHost: name === host, isConnected: true, hasCards: false, holeCards: null,
  });
  return {
    ...emptyTable({ code: 'ABEND', seats, smallBlind: sb, bigBlind: bb, stack }),
    handId: `abend-${id}`,
    seats: Array.from({ length: seats }, (_, i) => {
      const name = i === 0 ? you : others[i - 1];
      return name ? stool(i, name) : null;
    }),
  };
}
