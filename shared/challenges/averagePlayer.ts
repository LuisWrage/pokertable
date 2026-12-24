/**
 * What challenges bring somebody with average luck. The simulated season field (shared/competitive/seasonField.ts) earns by
 * it, so a real player's bonus is one everybody else gets too.
 */
import { HANDBOOK, MILESTONES, standingOf, type Line } from './handbook';
import { TASK_RP } from './tasks';

/** One pair is the measure of `stageRp`; read backwards it says how often a milestone comes. */
const PAIR_ONE_IN = HANDBOOK[0]!.oneIn!;
const oneIn = (line: Line): number => line.oneIn ?? line.rp[0]! ** 2 * PAIR_ONE_IN;
const LINES = [...HANDBOOK, ...MILESTONES].map((line) => ({ line, oneIn: oneIn(line) }));

/** Hands after which most players have the challenge: the one of the day, then the three of the week. */
const DAY_HANDS = 30;
const WEEK_TASKS = [
  { hands: 100, rp: TASK_RP.effort },
  { hands: 150, rp: TASK_RP.skill },
  { hands: 400, rp: TASK_RP.dare },
] as const;

export class AveragePlayer {
  private hands = 0;
  private lineRp = 0;
  private day = { n: -1, hands: 0 };
  private week = { n: -1, hands: 0 };

  /** RP that `hands` more hands bring on day `day` of the season. */
  play(hands: number, day: number): number {
    this.hands += hands;
    const before = this.lineRp;
    this.lineRp = LINES.reduce((sum, l) => sum + standingOf(l.line, this.hands / l.oneIn).earnedRp, 0);
    const week = Math.floor(day / 7);
    if (this.day.n !== day) this.day = { n: day, hands: 0 };
    if (this.week.n !== week) this.week = { n: week, hands: 0 };
    const full = (at: { hands: number }, goal: number) => at.hands < goal && at.hands + hands >= goal;
    const tasks = (full(this.day, DAY_HANDS) ? TASK_RP.day : 0) + WEEK_TASKS.reduce((sum, t) => sum + (full(this.week, t.hands) ? t.rp : 0), 0);
    this.day.hands += hands;
    this.week.hands += hands;
    return this.lineRp - before + tasks;
  }
}
