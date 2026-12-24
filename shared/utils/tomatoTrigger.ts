import type { CardCode, Rank } from '../types/protocol';
import { cardRank, getHeroHandHighlight } from './handHighlight';

/**
 * "Tomate werfen" eligibility. Pure and deterministic: the server calls it with the real hole cards when a hand
 * is lost at showdown or folded, and grants exactly one throw for that hand when it returns true.
 */

/** How long an earned tomato stays throwable (it also ends with the next hand, or after the throw). */
export const TOMATO_WINDOW_MS = 15_000;
/** Minimum pot (in big blinds) for a lost Top Pair / Overpair to count as a bad beat. */
export const TOMATO_TOP_PAIR_MIN_POT_BB = 20;

export type TomatoTriggerInput =
  | {
      /** Hero went to showdown (incl. an all-in runout) and the hand was settled. */
      kind: 'showdown';
      holeCards: CardCode[];
      board: CardCode[];
      /** Chips won minus chips committed in this hand. Must be negative (hero lost). */
      netResult: number;
      /** Pot total before rake, in chips. */
      potTotal: number;
      bigBlind: number;
    }
  | {
      /** Hero folded voluntarily. `board` = the community cards at the time of the fold (empty preflop). */
      kind: 'fold';
      holeCards: CardCode[];
      board: CardCode[];
    };

const TWO_PAIR_PLUS = new Set([
  'Two Pair',
  'Three of a Kind',
  'Straight',
  'Flush',
  'Full House',
  'Four of a Kind',
  'Straight Flush',
  'Royal Flush',
]);

const rankOf = (c: CardCode) => cardRank(c);
const suitOf = (c: CardCode) => c[1];
const R = (r: Rank) => cardRank(`${r}S` as CardCode);

/** Pocket pair at or above `minRank` (e.g. 'J' -> JJ, QQ, KK, AA). */
function isPocketPairAtLeast(hole: CardCode[], minRank: Rank): boolean {
  return hole.length === 2 && rankOf(hole[0]!) === rankOf(hole[1]!) && rankOf(hole[0]!) >= R(minRank);
}

/** Exactly the two ranks (any order); `suited` true / false / undefined = either. */
function isCombo(hole: CardCode[], a: Rank, b: Rank, suited?: boolean): boolean {
  if (hole.length !== 2) return false;
  const ranks = [rankOf(hole[0]!), rankOf(hole[1]!)].sort((x, y) => y - x);
  const want = [R(a), R(b)].sort((x, y) => y - x);
  if (ranks[0] !== want[0] || ranks[1] !== want[1]) return false;
  if (suited === undefined) return true;
  return (suitOf(hole[0]!) === suitOf(hole[1]!)) === suited;
}

/** Premium starting hand for the bad-beat rule: JJ+ or AK. */
export function isPremiumStartingHand(hole: CardCode[]): boolean {
  return isPocketPairAtLeast(hole, 'J') || isCombo(hole, 'A', 'K');
}

/** Painful preflop fold: 99+, AK, AQs, KQs. */
export function isPainfulPreflopFold(hole: CardCode[]): boolean {
  return (
    isPocketPairAtLeast(hole, '9') ||
    isCombo(hole, 'A', 'K') ||
    isCombo(hole, 'A', 'Q', true) ||
    isCombo(hole, 'K', 'Q', true)
  );
}

/**
 * Two Pair or better that uses at least one hole card (a pair or two pair that lies entirely on the board
 * belongs to everyone and does not count).
 */
export function hasTwoPairPlus(hole: CardCode[], board: CardCode[]): boolean {
  if (board.length < 3) return false;
  const hl = getHeroHandHighlight(hole, board);
  if (!hl || !TWO_PAIR_PLUS.has(hl.label)) return false;
  return hl.highlightedCards.some((c) => hole.includes(c));
}

/**
 * Top Pair (a hole card pairs the highest board card) or Overpair (pocket pair above every board card).
 * Postflop only.
 */
export function hasTopPairOrOverpair(hole: CardCode[], board: CardCode[]): boolean {
  if (board.length < 3 || hole.length !== 2) return false;
  const top = Math.max(...board.map(rankOf));
  const [a, b] = [rankOf(hole[0]!), rankOf(hole[1]!)];
  if (a === b && a > top) return true; // overpair
  return a === top || b === top; // top pair
}

/** True when this hand earns the player one tomato. */
export function isGoodHandForTomato(input: TomatoTriggerInput): boolean {
  const hole = input.holeCards ?? [];
  const board = input.board ?? [];
  if (hole.length !== 2) return false;

  if (input.kind === 'fold') {
    if (board.length === 0) return isPainfulPreflopFold(hole);
    return hasTwoPairPlus(hole, board) || hasTopPairOrOverpair(hole, board);
  }

  // Lost at showdown / after an all-in runout.
  if (!(input.netResult < 0)) return false;
  if (hasTwoPairPlus(hole, board)) return true;
  const bigPot = input.bigBlind > 0 && input.potTotal >= TOMATO_TOP_PAIR_MIN_POT_BB * input.bigBlind;
  if (bigPot && hasTopPairOrOverpair(hole, board)) return true;
  return isPremiumStartingHand(hole);
}
