/** How often the own hand wins against a range, in percent; a split counts half. Used to make the hands of the day and to check them. */
import { createShuffledDeck, evaluateHand } from '../engine/pokerEngine';
import type { CardCode } from '../types/protocol';
import { seededRandom } from '../utils/seededRandom';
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

/** Boards drawn before the flop: the answer is then off by less than two in a hundred. */
const DRAWN = 3000;

/** How often the own hand beats these hands, all of them known, with every card that can still come. */
export function chanceOfHands(hole: readonly CardCode[], board: readonly CardCode[], others: ReadonlyArray<readonly CardCode[]>): number {
  const left = without(...hole, ...board, ...others.flat());
  let won = 0;
  let all = 0;
  const count = (cards: readonly CardCode[]) => {
    const mine = evaluateHand([...hole, ...cards]).score;
    const scores = others.map((o) => evaluateHand([...o, ...cards]).score);
    const best = Math.max(...scores);
    won += mine > best ? 1 : mine === best ? 1 / (1 + scores.filter((s) => s === best).length) : 0;
    all += 1;
  };
  if (board.length >= 3) {
    const runOut = (cards: readonly CardCode[], from: number): void => {
      if (cards.length === 5) return count(cards);
      for (let i = from; i < left.length; i++) runOut([...cards, left[i]], i + 1);
    };
    runOut(board, 0);
  } else {
    // The same cards always get the same answer.
    const random = seededRandom([...hole, ...others.flat()].join(''));
    while (all < DRAWN) {
      const cards = new Set<CardCode>();
      while (cards.size < 5) cards.add(left[Math.floor(random() * left.length)]);
      count([...cards]);
    }
  }
  return (100 * won) / all;
}

/** On the river: how many hands of the range the own one beats. A pair that lies on the board for everybody makes nobody's hand. */
export function chanceOnRiver(hole: readonly CardCode[], board: readonly CardCode[], range: 'anyPair' | 'topPair'): number {
  const shared = evaluateHand([...board]).category;
  const mine = evaluateHand([...hole, ...board]).score;
  const others = handsIn(range, board, without(...hole, ...board)).map((o) => evaluateHand([...o, ...board])).filter((h) => h.category > shared);
  if (!others.length) return 0;
  return (100 * others.reduce((sum, h) => sum + (mine > h.score ? 1 : mine === h.score ? 0.5 : 0), 0)) / others.length;
}
