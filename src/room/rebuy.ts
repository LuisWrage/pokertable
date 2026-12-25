import { isPublicTable } from '../../shared/utils/tableCodes';
import type { ClientMessage, PublicSeatState, PublicTableState } from '../../shared/types/protocol';

/** Buys in for the start stack again. The host decides about rebuys, so the host's own one needs no request to themselves. */
export function requestRebuy(state: PublicTableState, me: PublicSeatState | null, send: (msg: ClientMessage) => void): void {
  send({ type: 'game:requestRebuy', amount: state.config.startingStack });
  if (me?.isHost && !isPublicTable(state)) send({ type: 'admin:approveRebuy', playerId: me.playerId, approved: true });
}

/** The player has asked and the host has not answered yet. */
export const awaitsRebuy = (state: PublicTableState, me: PublicSeatState | null): boolean =>
  !!me && state.pendingRebuys.some((r) => r.playerId === me.playerId);
