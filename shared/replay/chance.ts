/** How often the own hand wins, in percent; a split counts half. */
import { createShuffledDeck, evaluateHand } from '../engine/pokerEngine';
import type { CardCode } from '../types/protocol';
import { seededRandom } from '../utils/seededRandom';
import { handsIn, type RangeId } from './ranges';

const without = (...gone: readonly CardCode[]) => createShuffledDeck().sort().filter((c) => !gone.includes(c));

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
export function chanceOnRiver(hole: readonly CardCode[], board: readonly CardCode[], range: RangeId): number {
  const shared = evaluateHand([...board]).category;
  const mine = evaluateHand([...hole, ...board]).score;
  const others = handsIn(range, board, without(...hole, ...board)).map((o) => evaluateHand([...o, ...board])).filter((h) => h.category > shared);
  if (!others.length) return 0;
  return (100 * others.reduce((sum, h) => sum + (mine > h.score ? 1 : mine === h.score ? 0.5 : 0), 0)) / others.length;
}
