import { createContext, useContext } from 'react';

/** Table-level competitive hooks for seats (desktop stool and phone tile) without threading props. */
export interface CompetitiveTableApi {
  /** Click / tap on another player's AFK seat: opens the kick popover at that seat. */
  onAfkSeat: (seatIndex: number, rect: DOMRect) => void;
}

export const CompetitiveTableContext = createContext<CompetitiveTableApi | null>(null);

export function useCompetitiveTable(): CompetitiveTableApi | null {
  return useContext(CompetitiveTableContext);
}
