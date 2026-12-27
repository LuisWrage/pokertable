import { useRef } from 'react';
import type { PublicSeatState, PublicTableState } from '../../shared/types/protocol';

/**
 * One set of numbers for every card that moves, on the phone and on the desktop.
 *
 * - One way, one ease. A flight never gets a middle keyframe with an ease of its own: the ease restarts there and
 *   the card stops in mid-air.
 * - A card travels on its back and turns over as it lands. It never appears edge-on out of nothing.
 * - Flights and turns animate the whole `transform` string, never `x` / `scale` / `rotateY` apart: only then does the
 *   browser run them on the compositor, where a busy page (new state, sound, timers) cannot make them stutter.
 *   Start and end therefore list the same functions in the same order.
 * - A turn is an even swing. An ease that leaps at the start is through the first quarter turn in three frames.
 */
type Bezier = [number, number, number, number];

/** Dealt card: leaves the deck quickly, lands softly. */
export const CARD_GLIDE_EASE: Bezier = [0.25, 0.6, 0.3, 1];
/** Shown or folded card: is picked up, moves, lands softly. */
export const CARD_THROW_EASE: Bezier = [0.3, 0.15, 0.2, 1];
/** A card that is looked at or comes late: off at once, a long soft landing. */
export const CARD_LAND_EASE: Bezier = [0.22, 1, 0.36, 1];
/** Turn from the back onto the face (or the other way round). */
export const CARD_TURN_EASE: Bezier = [0.45, 0, 0.25, 1];
/** A card that appears on the deck fades in over this time (s), then it is solid for its whole way. */
export const CARD_FADE_S = 0.07;

/** Community card: glide, turn that starts on the way, step between two cards (s). Ends after BOARD_DEAL_MS. */
export const BOARD_GLIDE_S = 0.34;
export const BOARD_TURN_AT_S = 0.13;
export const BOARD_TURN_S = 0.32;
export const BOARD_STAGGER_S = 0.13;

/** Community cards come down from above their own slot: a card from the middle would cross the ones that lie there. */
export const BOARD_SIDEWAYS = 0.25;
/** The hand is over: board, own cards and shown hands leave the table together (s). */
export const CLEAR_S = 0.26;

/** Hole cards: glide from the deck to the seat, the own cards turn as they land (s). */
export const DEAL_GLIDE_S = 0.4;
export const DEAL_TURN_AT_S = 0.2;
export const DEAL_TURN_S = 0.34;

/** A hand that turns over where it lies (showdown, Show One / Both): turn, and card 2 after card 1 (s). */
export const REVEAL_TURN_S = 0.42;
export const REVEAL_STAGGER_S = 0.07;

/** Portrait phone: the own cards are pushed onto the felt to be shown (--card-push in portraitTable.css), card 2 after card 1 (s). */
export const SHOW_PUSH_S = 0.42;
export const SHOW_PUSH_STAGGER_S = 0.05;
/** Wide table: a shown card is thrown from the seat onto the felt, card 2 after card 1 (s). */
export const SHOW_THROW_S = 0.46;
export const SHOW_THROW_STAGGER_S = 0.09;

/** Portrait phone: the own pair glides to its muck pile and turns on the way (s). */
export const HERO_THROW_S = 0.46;
export const HERO_THROW_TURN_S = 0.4;
/** A folded pair of somebody else leaves for the middle (s). */
export const FOLD_LEAVE_S = 0.4;
/** The own folded pair turns up to be looked at again and back (s). */
export const PEEK_TURN_S = 0.28;

/** Rabbit hunt: way from the deck, step between two cards, turn of the cards that lie face down already (s). */
export const RABBIT_GLIDE_S = 0.46;
export const RABBIT_STAGGER_S = 0.09;
export const RABBIT_TURN_S = 0.38;

/** The winning cards rise one after the other, those in the hand first, then the board from the left (s). */
export const WIN_STEP_S = 0.055;

/** Three-card hand: one card is laid down while the other two close up to the pair (s). */
export const LAY_DOWN_S = 0.42;

/** Wait (s) of hole card `card` (0 / 1, in a three-card hand also 2) of the seat that is dealt as number `order` (0 = first). */
export function dealDelayS(order: number, card: number): number {
  return order * 0.05 + card * 0.09;
}

/** The next hand waits this long (s) for the old cards to leave. */
export const DEAL_AFTER_CLEAR_S = 0.22;

/**
 * Wait (s) before the first card of a new hand. The server clears the table and deals in one snapshot; without the
 * wait the new cards fly through the old ones. 0 when the table was empty.
 */
export function dealLeadS(prev: PublicTableState | null, next: PublicTableState): number {
  if (!prev || prev.handId === next.handId) return 0;
  return prev.board.length > 0 || prev.seats.some((s) => s?.hasCards) ? DEAL_AFTER_CLEAR_S : 0;
}

/** `dealLeadS` of the running hand, decided in the render that brings the new cards. */
export function useDealLead(state: PublicTableState | null): number {
  const ref = useRef<{ state: PublicTableState | null; lead: number }>({ state: null, lead: 0 });
  const cur = ref.current;
  if (cur.state !== state) ref.current = { state, lead: !state ? 0 : cur.state?.handId === state.handId ? cur.lead : dealLeadS(cur.state, state) };
  return ref.current.lead;
}

/** Seconds after the deal until both own cards can be read (the second one is well past its edge). */
export function ownCardsReadS(order: number): number {
  return dealDelayS(order, 1) + DEAL_TURN_AT_S + DEAL_TURN_S * 0.6;
}

/** Seconds after the snapshot until the last of `added` new community cards can be read. */
export function boardReadS(added: number, lead: number): number {
  return added <= 0 ? 0 : lead + (added - 1) * BOARD_STAGGER_S + BOARD_TURN_AT_S + BOARD_TURN_S * 0.6;
}

/** Position of a seat in the deal: the seat left of the dealer gets the first card, empty seats are skipped. */
export function dealOrder(seats: ReadonlyArray<PublicSeatState | null>, dealerSeatIndex: number, seatIndex: number): number {
  const n = seats.length;
  if (n === 0) return 0;
  const first = dealerSeatIndex >= 0 ? dealerSeatIndex + 1 : 0;
  let order = 0;
  for (let k = 0; k < n; k++) {
    const i = (first + k) % n;
    if (i === seatIndex) return order;
    if (seats[i]?.hasCards) order++;
  }
  return 0;
}
