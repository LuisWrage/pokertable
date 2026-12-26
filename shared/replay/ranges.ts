/** Which hands somebody plays a certain way. */
import { evaluateHand } from '../engine/pokerEngine';
import type { CardCode } from '../types/protocol';

export type RangeId = 'topPair' | 'anyPair';

const RANKS = '23456789TJQKA';
const rankOf = (c: CardCode): number => RANKS.indexOf(c[0]);

/** What the hole cards make beyond the cards everybody shares. */
const made = (hole: readonly CardCode[], board: readonly CardCode[]): number => evaluateHand([...hole, ...board]).category;

const IN_RANGE: Record<RangeId, (hole: readonly CardCode[], board: readonly CardCode[]) => boolean> = {
  topPair: (hole, board) => {
    const category = made(hole, board);
    if (category !== 1) return category > 1;
    const top = Math.max(...board.map(rankOf));
    return hole.some((c) => rankOf(c) === top) || (hole[0][0] === hole[1][0] && rankOf(hole[0]) > top);
  },
  anyPair: (hole, board) => made(hole, board) >= 1,
};

/** Every hand of the range that can still be out there. */
export function handsIn(range: RangeId, board: readonly CardCode[], left: readonly CardCode[]): Array<[CardCode, CardCode]> {
  const hands: Array<[CardCode, CardCode]> = [];
  left.forEach((a, i) => left.slice(i + 1).forEach((b) => { if (IN_RANGE[range]([a, b], board)) hands.push([a, b]); }));
  return hands;
}
