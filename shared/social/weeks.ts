/** The hands of an account week by week, so it can see how its game changes. Only the account itself gets them. */
import { weekNumber } from '../utils/germanTime';
import type { Career } from './career';

type Sums = Pick<Career, 'hands' | 'won' | 'played' | 'showdowns' | 'showdownsWon' | 'folds' | 'goodFolds'>;
export interface PlayedWeek extends Sums {
  /** Number of the German week (germanTime.ts). */
  n: number;
}

/** The last finished week and the latest one played before it. */
export interface TwoWeeks {
  last: Sums;
  before: Sums;
}

/** The running week, the finished one, and two more in case one was left out. */
const KEPT = 4;
const SUMS = ['hands', 'won', 'played', 'showdowns', 'showdownsWon', 'folds', 'goodFolds'] as const;

const add = (week: PlayedWeek, more: Sums): PlayedWeek => ({ ...week, ...Object.fromEntries(SUMS.map((k) => [k, week[k] + more[k]])) });

/** `at`: when the hands were played. */
export function addToWeek(weeks: readonly PlayedWeek[], hands: Sums, at: number): PlayedWeek[] {
  const n = weekNumber(at);
  const empty: PlayedWeek = { n, hands: 0, won: 0, played: 0, showdowns: 0, showdownsWon: 0, folds: 0, goodFolds: 0 };
  const week = add(weeks.find((w) => w.n === n) ?? empty, hands);
  return [...weeks.filter((w) => w.n !== n), week].sort((a, b) => a.n - b.n).slice(-KEPT);
}

/** `seasons`: the weeks of every season; a season can end in the middle of one. Null: nothing to compare. */
export function twoWeeks(seasons: ReadonlyArray<readonly PlayedWeek[]>, now: number): TwoWeeks | null {
  const all = new Map<number, PlayedWeek>();
  for (const week of seasons.flat()) all.set(week.n, all.has(week.n) ? add(all.get(week.n)!, week) : week);
  const finished = weekNumber(now) - 1;
  const last = all.get(finished);
  const before = [...all.values()].filter((w) => w.n < finished).sort((a, b) => b.n - a.n)[0];
  return last && before ? { last, before } : null;
}
