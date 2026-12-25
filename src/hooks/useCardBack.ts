import { createContext, createElement, useContext, type ReactNode } from 'react';
import { useCompetitiveTable } from '../components/competitive/competitiveContext';
import { cardBackSrc } from '../../shared/config/assets';
import { DECK_BACK_SRC, type DeckId } from '../../shared/cosmetics/loadout';

/** The card back worn by the seat whose cards render below (absent = the table's own back). */
const SeatDeckContext = createContext<DeckId | undefined>(undefined);

/** Face-down cards of one seat (hole cards, fold throw, muck) show that player's equipped card back. */
export function SeatDeck({ deck, children }: { deck: DeckId | undefined; children: ReactNode }) {
  return createElement(SeatDeckContext.Provider, { value: deck }, children);
}

/**
 * The card back to draw: the seat's equipped deck inside <SeatDeck>, else the table's back (competitive tables use
 * the aizome variant of the same vector back). Board cards never sit inside a SeatDeck, so they keep the table back.
 */
export function useCardBack(): string {
  const deck = useContext(SeatDeckContext);
  const table = cardBackSrc(useCompetitiveTable() !== null);
  return deck ? DECK_BACK_SRC[deck] : table;
}
