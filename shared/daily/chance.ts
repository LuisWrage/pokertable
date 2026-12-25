/** How often the own hand wins against a range, in percent; a split counts half. Used to make the hands of the day and to check them. */
import { createShuffledDeck, evaluateHand } from '../engine/pokerEngine';
import type { CardCode } from '../types/protocol';
import { handsIn, type RangeId } from './ranges';

const without = (...gone: readonly CardCode[]) => createShuffledDeck().sort().filter((c) => !gone.includes(c));

/** Every hand of the range with every card that can still come; `every`: only each n-th way it can come, for a first look. */
export function chanceAgainst(hole: readonly CardCode[], board: readonly CardCode[], range: RangeId, every = 1): number {
  const left = without(...hole, ...board);
  const others = handsIn(range, board, left);
  let won = 0;
  let all = 0;
  let n = 0;
  const runOut = (cards: readonly CardCode[], from: number) => {
    if (cards.length < 5) {
      for (let i = from; i < left.length; i++) runOut([...cards, left[i]], i + 1);
      return;
    }
    if (n++ % every) return;
    const mine = evaluateHand([...hole, ...cards]).score;
    for (const other of others) {
      if (cards.includes(other[0]) || cards.includes(other[1])) continue;
      const result = mine - evaluateHand([...other, ...cards]).score;
      won += result > 0 ? 1 : result === 0 ? 0.5 : 0;
      all += 1;
    }
  };
  runOut(board, 0);
  return (100 * won) / all;
}

/** Before the flop there are too many boards to look at all of them. */
export function chancePreflop(hole: readonly CardCode[], range: RangeId, tries: number, random: () => number): number {
  const left = without(...hole);
  const others = handsIn(range, [], left);
  let won = 0;
  for (let n = 0; n < tries; n++) {
    const other = others[Math.floor(random() * others.length)];
    const board: CardCode[] = [];
    while (board.length < 5) {
      const c = left[Math.floor(random() * left.length)];
      if (!board.includes(c) && !other.includes(c)) board.push(c);
    }
    const result = evaluateHand([...hole, ...board]).score - evaluateHand([...other, ...board]).score;
    won += result > 0 ? 1 : result === 0 ? 0.5 : 0;
  }
  return (100 * won) / tries;
}
