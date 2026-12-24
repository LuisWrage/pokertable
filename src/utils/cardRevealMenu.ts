import type { CardCode, PublicSeatState, PublicTableState, Street } from '../../shared/types/protocol';

/**
 * Post-hand "Zeigen" menu: one derived visibility rule for desktop and mobile portrait.
 *
 * The menu is never kept open by a local timer. It is visible only while the server reports the post-hand show
 * window of exactly the hand that just ended (`showWindowHandId === handId`). The moment the next hand is dealt
 * (phase `preflop`, new `handId`) or the table moves on (`waiting`), it is false in the very same state snapshot,
 * so the menu unmounts in the same render that brings the new hole cards. `lastHandLog` stays for the ledger and
 * never opens the menu by itself.
 */

/** Table phase as the reveal menu sees it: a betting street, or the post-hand window of the ended hand. */
export type RevealTablePhase = Street | 'post-hand';

export interface CardRevealMenuInput {
  phase: RevealTablePhase;
  /** `state.handId` of the snapshot being rendered. */
  handId: string;
  /** Hand whose post-hand show window is open (`state.showWindowHandId`), null otherwise. */
  endedHandId: string | null;
  /** `state.lastHandLog?.handId`: the hand the ledger summary belongs to. */
  lastHandSummaryHandId: string | null;
  /** The hero won this ended hand without a showdown (only then is the menu offered). */
  heroWonWithoutShowdown: boolean;
  /** The hero still holds a seat at the table. */
  heroSeated: boolean;
  /** The hero's hole cards in this same snapshot (the ended hand's cards while the window is open). */
  heroHoleCards: readonly CardCode[] | null;
  /** Hole card indices the server already tabled for the hero (`shownCardIndices`). */
  shownCardIndices: readonly number[];
  /** Hand for which the hero already finished the menu with "Beide zeigen" (local, keyed by hand). */
  closedHandId: string | null;
}

/** Post-hand only when the server says the show window of the current hand is open; otherwise the street. */
export function revealTablePhase(state: Pick<PublicTableState, 'street' | 'handId' | 'showWindowHandId'>): RevealTablePhase {
  const ended = state.showWindowHandId ?? null;
  return ended !== null && ended === state.handId ? 'post-hand' : state.street;
}

export function shouldShowCardRevealMenu(input: CardRevealMenuInput): boolean {
  const { phase, handId, endedHandId } = input;
  if (phase !== 'post-hand') return false;
  if (!endedHandId || endedHandId !== handId) return false;
  if (input.lastHandSummaryHandId !== endedHandId) return false;
  if (!input.heroSeated || !input.heroWonWithoutShowdown) return false;
  if (input.closedHandId === endedHandId) return false;
  const cards = input.heroHoleCards;
  if (!cards || cards.length < 2 || cards.some((c) => !c)) return false;
  const unshown = [0, 1].some((i) => !input.shownCardIndices.includes(i));
  return unshown;
}

/** Builds the menu input from one state snapshot, so every field belongs to the same moment. */
export function cardRevealMenuInput(
  state: PublicTableState | null,
  me: PublicSeatState | null,
  heroPlayerId: string | null,
  closedHandId: string | null,
): CardRevealMenuInput {
  const log = state?.lastHandLog ?? null;
  const endedHandId = state?.showWindowHandId ?? null;
  return {
    phase: state ? revealTablePhase(state) : 'waiting',
    handId: state?.handId ?? '',
    endedHandId,
    lastHandSummaryHandId: log?.handId ?? null,
    heroWonWithoutShowdown: !!log && !!heroPlayerId && log.winners.some((w) => w.playerId === heroPlayerId && !w.handName),
    heroSeated: !!me && !!heroPlayerId && me.playerId === heroPlayerId,
    heroHoleCards: me?.holeCards ?? null,
    shownCardIndices: me?.shownCardIndices ?? [],
    closedHandId,
  };
}
