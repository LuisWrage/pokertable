/**
 * What one finished hand adds to the career of a player (shared/social/career.ts). Pure: the table says what happened
 * (party/table/challenges.ts).
 */
import { evaluateHand } from '../shared/engine/pokerEngine';
import { bestFive, EMPTY_CAREER, type BestHand, type Career } from '../shared/social/career';
import type { HandActionRecord } from '../shared/types/economy';
import type { CardCode } from '../shared/types/protocol';

export interface CareerFacts {
  playerId: string;
  won: boolean;
  /** Size of the pots this player won, in big blinds. */
  potBb: number;
  actions: readonly HandActionRecord[];
  board: readonly CardCode[];
  hole: readonly CardCode[];
  /** The hands everybody saw at the showdown, by player. Empty when all others folded. */
  shown: ReadonlyMap<string, readonly CardCode[]>;
}

/** A hand of one's own that everybody has seen. Null while the board has no five cards to choose from, or when it plays alone. */
export function handShown(hole: readonly CardCode[], board: readonly CardCode[]): BestHand | null {
  if (hole.length !== 2 || board.length < 3) return null;
  const { score } = evaluateHand([...hole, ...board]);
  if (board.length === 5 && evaluateHand([...board]).score === score) return null;
  return { cards: bestFive(hole, board), score };
}

export function careerOfHand(h: CareerFacts): Career {
  const mine = h.actions.filter((a) => a.playerId === h.playerId);
  const stayed = h.shown.has(h.playerId);
  const laidDown = h.shown.size > 0 && h.hole.length === 2 && mine.some((a) => a.action === 'fold' && a.street !== 'preflop');
  const scoreOf = (cards: readonly CardCode[]) => evaluateHand([...cards, ...h.board]).score;
  return {
    ...EMPTY_CAREER,
    hands: 1,
    won: Number(h.won),
    played: Number(mine.some((a) => a.street === 'preflop' && a.action !== 'fold' && a.action !== 'check')),
    showdowns: Number(stayed),
    showdownsWon: Number(stayed && h.won),
    folds: Number(laidDown),
    goodFolds: Number(laidDown && scoreOf(h.hole) < Math.max(...[...h.shown.values()].map(scoreOf))),
    potBb: h.won ? Math.round(h.potBb) : 0,
    best: stayed && h.won ? handShown(h.hole, h.board) : null,
  };
}
