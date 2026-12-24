/**
 * Which challenges a won hand counts for (docs: Handbuch, luis 23.12.2026). Pure: the table says what happened
 * (party/table/challenges.ts), the season book adds it up. Losing and going all-in never count for anything.
 */
import { evaluateHand } from '../shared/engine/pokerEngine';
import type { LineId } from '../shared/challenges/handbook';
import type { Tally } from '../shared/challenges/seasonProgress';
import type { TaskId } from '../shared/challenges/tasks';
import type { CardCode } from '../shared/types/protocol';

/** Fewer players in a hand could simply push chips to each other. */
export const MIN_PLAYERS = 3;
/** "Drei in Folge" counts at every third win in a row. */
const STREAK = 3;
/** "Ausdauer" counts every so many hands at one table. */
const STAMINA_HANDS = 18;

type Gains = Pick<Tally, 'lines' | 'tasks'>;

/** What the result alone says, without a look at any card. */
export interface HandResultFacts {
  /** Got more out than put in. */
  won: boolean;
  showdown: boolean;
  /** Size of the pots this player won, in big blinds. */
  potBb: number;
  /** Opponents who lost their last chips to this player. */
  knockouts: number;
  /** Wins in a row, this hand included. */
  streak: number;
  /** Hands at this table, this one included; null when this hand was not played (the clock ran out). */
  handsHere: number | null;
}

export function gainsOfResult(h: HandResultFacts): Gains {
  const lines: LineId[] = [];
  const tasks: TaskId[] = [];
  if (h.handsHere && h.handsHere % STAMINA_HANDS === 0) lines.push('stamina');
  if (!h.won) return { lines, tasks };
  for (let i = 0; i < h.knockouts; i++) lines.push('knockout');
  if (h.streak % STREAK === 0) lines.push('streak');
  tasks.push('win-three');
  if (h.showdown) tasks.push('showdown');
  if (h.potBb >= 20) tasks.push('pot-20');
  if (h.potBb >= 100) tasks.push('pot-100');
  if (h.streak >= 2) tasks.push('two-in-a-row');
  return { lines, tasks };
}

const BY_CATEGORY: ReadonlyArray<LineId | null> = [null, 'pair', 'twoPair', 'trips', 'straight', 'flush', 'fullHouse', 'quads', 'straightFlush'];
const RANKS = '23456789TJQKA';

/**
 * What the cards say, once everybody has seen them. `bluff`: everybody folded on the river to a hand without a pair.
 * A hand that lies on the table completely belongs to nobody and counts for nothing.
 */
export function gainsOfCards(hole: readonly CardCode[], board: readonly CardCode[], bluff: boolean): Gains {
  const [a, b] = hole;
  if (!a || !b) return { lines: [], tasks: [] };
  const lines: LineId[] = [];
  const tasks: TaskId[] = [];
  if (board.length >= 3) {
    const best = evaluateHand([...hole, ...board]);
    if (board.length === 5 && evaluateHand([...board]).score === best.score) return { lines, tasks };
    const line = best.name === 'Royal Flush' ? 'royalFlush' : BY_CATEGORY[best.category];
    if (line) lines.push(line);
    if (best.category >= 3) tasks.push('trips-three');
    if (best.category === 4 || best.category === 5 || best.category === 8) tasks.push('straight-or-flush');
  }
  const [low, high] = [RANKS.indexOf(a[0]!), RANKS.indexOf(b[0]!)].sort((x, y) => x - y) as [number, number];
  if (low === high) tasks.push('pocket-pair');
  if (a[1] === b[1]) tasks.push('suited');
  if (high === RANKS.indexOf('A')) tasks.push('ace');
  if (high < RANKS.indexOf('T')) tasks.push('small-cards');
  if (low === RANKS.indexOf('2') && high === RANKS.indexOf('7')) tasks.push('seven-two');
  if (bluff) {
    lines.push('bluff');
    tasks.push('shown-bluff');
  }
  return { lines, tasks };
}
