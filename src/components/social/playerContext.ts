import { createContext, useContext } from 'react';
import type { PublicSeatState } from '../../../shared/types/protocol';

/** Stools and ranking rows open the window of a player without threading props through both tables. */
export interface TablePlayers {
  open: (seat: Pick<PublicSeatState, 'playerId' | 'name'>, from: Element) => void;
  /** Whose window is open. */
  shown: string | null;
}

/** Null: nobody could answer for a player, because accounts are off. */
export const TablePlayersContext = createContext<TablePlayers | null>(null);

export const useTablePlayers = (): TablePlayers | null => useContext(TablePlayersContext);

/** On everything a tap opens the window with, so that a tap there switches or closes it instead of doing both. */
export const OPENS_PLAYER = { 'data-opens-player': '' };
