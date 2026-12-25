/** Which hands somebody plays a certain way: the read a spot of the day gives, and the odds that follow from it. */
import { evaluateHand } from '../engine/pokerEngine';
import type { CardCode } from '../types/protocol';

export type RangeId = 'pairOrAce' | 'broadway' | 'strong' | 'premium' | 'topPair' | 'twoPair' | 'anyPair';

const RANKS = '23456789TJQKA';
const rankOf = (c: CardCode): number => RANKS.indexOf(c[0]);
const TEN = RANKS.indexOf('T');

/** What the hole cards make beyond the cards everybody shares. The board of a spot never holds a pair. */
const made = (hole: readonly CardCode[], board: readonly CardCode[]): number => evaluateHand([...hole, ...board]).category;

const IN_RANGE: Record<RangeId, (hole: readonly CardCode[], board: readonly CardCode[]) => boolean> = {
  pairOrAce: ([a, b]) => a[0] === b[0] || a[0] === 'A' || b[0] === 'A',
  broadway: ([a, b]) => rankOf(a) >= TEN && rankOf(b) >= TEN,
  strong: ([a, b]) => (a[0] === b[0] ? rankOf(a) >= RANKS.indexOf('8') : isAceWith(a, b, 'KQ')),
  premium: ([a, b]) => (a[0] === b[0] ? rankOf(a) >= RANKS.indexOf('Q') : isAceWith(a, b, 'K')),
  topPair: (hole, board) => {
    const category = made(hole, board);
    if (category !== 1) return category > 1;
    const top = Math.max(...board.map(rankOf));
    return hole.some((c) => rankOf(c) === top) || (hole[0][0] === hole[1][0] && rankOf(hole[0]) > top);
  },
  twoPair: (hole, board) => made(hole, board) >= 2,
  anyPair: (hole, board) => made(hole, board) >= 1,
};

function isAceWith(a: CardCode, b: CardCode, others: string): boolean {
  return (a[0] === 'A' && others.includes(b[0])) || (b[0] === 'A' && others.includes(a[0]));
}

/** Every hand of the range that can still be out there. */
export function handsIn(range: RangeId, board: readonly CardCode[], left: readonly CardCode[]): Array<[CardCode, CardCode]> {
  const hands: Array<[CardCode, CardCode]> = [];
  left.forEach((a, i) => left.slice(i + 1).forEach((b) => { if (IN_RANGE[range]([a, b], board)) hands.push([a, b]); }));
  return hands;
}
