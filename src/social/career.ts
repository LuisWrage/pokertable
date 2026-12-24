/**
 * What a player has done at the tables that count (public and Competitive ones, never private rounds): the numbers of a
 * player window. Plain sums, so hands can be added in any order and the seasons of an account add up to one career.
 */
import type { CardCode } from '../types/protocol';
import { cardRank, getHeroHandHighlight } from '../utils/handHighlight';

export interface BestHand {
  /** The five cards, the ones that make the hand first. */
  cards: CardCode[];
  /** Strength as the engine counts it (`evaluateHand`). */
  score: number;
}

export interface Career {
  /** Hands dealt in. */
  hands: number;
  /** Got more out than put in. */
  won: number;
  /** Put chips in before the flop by choice. */
  played: number;
  showdowns: number;
  showdownsWon: number;
  /** Laid down after the flop, and a showdown told afterwards whether that was right. */
  folds: number;
  /** Of these: the hand would have lost. */
  goodFolds: number;
  /** Biggest pot won, in big blinds. */
  potBb: number;
  /** Best hand won with and shown. */
  best: BestHand | null;
}

export const EMPTY_CAREER: Career = {
  hands: 0, won: 0, played: 0, showdowns: 0, showdownsWon: 0, folds: 0, goodFolds: 0, potBb: 0, best: null,
};

const stronger = (a: BestHand | null, b: BestHand | null): BestHand | null => (!a || (b && b.score > a.score) ? b : a);

export function addCareer(a: Career, b: Career): Career {
  return {
    hands: a.hands + b.hands,
    won: a.won + b.won,
    played: a.played + b.played,
    showdowns: a.showdowns + b.showdowns,
    showdownsWon: a.showdownsWon + b.showdownsWon,
    folds: a.folds + b.folds,
    goodFolds: a.goodFolds + b.goodFolds,
    potBb: Math.max(a.potBb, b.potBb),
    best: stronger(a.best, b.best),
  };
}

/** The best five of two hole cards and the board: the cards that make the hand first, then the highest others. */
export function bestFive(hole: readonly CardCode[], board: readonly CardCode[]): CardCode[] {
  const made = getHeroHandHighlight([...hole], [...board])?.highlightedCards ?? [];
  const rest = [...hole, ...board].filter((c) => !made.includes(c)).sort((x, y) => cardRank(y) - cardRank(x));
  return [...made, ...rest].slice(0, 5);
}
