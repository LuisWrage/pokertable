/**
 * How far one account is in a season, and what a hand adds to it. Pure arithmetic without I/O: the server counts with it
 * (worker/seasonBook.ts), the lobby only gets the outcome (`ChallengeProgress`).
 */
import { strikesInWindow } from '../competitive/competitiveEngine';
import { addCareer, EMPTY_CAREER, type Career } from '../social/career';
import { addToWeek, type PlayedWeek } from '../social/weeks';
import { canPayRefill, refillPrice } from '../competitive/refill';
import type { CompetitiveTier, RankId } from '../competitive/tiers';
import type { ChallengeStep } from '../types/protocol';
import { dayNumber, weekNumber } from '../utils/germanTime';
import { HANDBOOK, MILESTONES, standingOf, type Line, type LineId } from './handbook';
import { TASK_RP, tasksAt, type Task, type TaskId } from './tasks';

/** What one or several finished hands brought one player. */
export interface Tally {
  /** Hands played. */
  hands: number;
  /** One entry per win; two opponents knocked out at once are two. */
  lines: LineId[];
  /** Every challenge these hands fulfil or bring forward, whether it is asked for today or not. */
  tasks: TaskId[];
  /** What the hands add to the numbers in the player window. */
  career?: Career;
}

/** A finished Competitive session as it goes into the season. */
export interface SessionResult {
  rpDelta: number;
  hands: number;
  netBb: number;
  /** Left before the promised hands were played. */
  early: boolean;
}

export interface SeasonProgress {
  /** Wins of the season, missing = none. */
  lines: Partial<Record<LineId, number>>;
  /** Count of the challenge of day / week `n` (German calendar). Another number: not begun yet. */
  day: { n: number; count: number };
  week: { n: number; counts: Partial<Record<TaskId, number>> };
  /** Last day with a counted hand. */
  playedOn: number;
  competitive: { sessions: number; hands: number; netBb: number };
  /** Best league of the season. It stays when RP are lost again; null = no RP yet. */
  league: RankId | null;
  /** The hands of the season as the player window shows them. */
  career: Career;
  /** The same hands, the last weeks one by one. */
  weeks: PlayedWeek[];
  /** Early leaves of the last 24 hours. */
  leaves: number[];
  /** Chips bought with RP on day `n` (German calendar): each one makes the next dearer. */
  refills: { n: number; count: number };
  /** Ids of the last bookings, newest last: a repeated one counts nothing. */
  booked: string[];
}

export const EMPTY_PROGRESS: SeasonProgress = {
  lines: {}, day: { n: 0, count: 0 }, week: { n: 0, counts: {} }, playedOn: 0,
  competitive: { sessions: 0, hands: 0, netBb: 0 }, league: null, career: EMPTY_CAREER, weeks: [], leaves: [], refills: { n: 0, count: 0 }, booked: [],
};

/** Bookings an account remembers. Several tables of one account together write far fewer before a retry is through. */
const MAX_BOOKED = 24;

export const isBooked = (p: SeasonProgress, id: string): boolean => p.booked.includes(id);
export const withBooking = (p: SeasonProgress, id: string): SeasonProgress => ({ ...p, booked: [...p.booked, id].slice(-MAX_BOOKED) });

const LINES: readonly Line[] = [...HANDBOOK, ...MILESTONES];
/** They grow with every hand. The table mentions them only when they are full. */
const QUIET: ReadonlySet<LineId | TaskId> = new Set<LineId | TaskId>(['stamina', 'hands-100', 'days-4']);

const stepOf = (name: string, count: number, goal: number, rp: number): ChallengeStep => ({ name, count, goal, rp });

export interface Counted {
  progress: SeasonProgress;
  /** RP of everything that became full. */
  rp: number;
  /** For the note at the table. */
  steps: ChallengeStep[];
}

/**
 * `now`: when the hand was played. A booking can arrive days late (worker/keptBookings.ts): it counts for the season, but
 * a day or a week that is over never takes the place of the running one, or its challenge would pay a second time.
 */
export function countTally(before: SeasonProgress, tally: Tally, now: number): Counted {
  const steps: ChallengeStep[] = [];
  let rp = 0;

  const lines = { ...before.lines };
  for (const line of LINES) {
    const wins = tally.lines.filter((id) => id === line.id).length;
    if (!wins) continue;
    const old = standingOf(line, lines[line.id] ?? 0);
    lines[line.id] = (lines[line.id] ?? 0) + wins;
    if (old.done) continue;
    const at = standingOf(line, lines[line.id]!);
    const paid = at.earnedRp - old.earnedRp;
    rp += paid;
    // A stage that became full is shown full, not as the empty next one.
    if (paid) steps.push(stepOf(line.name, line.stages[at.full - 1], line.stages[at.full - 1], paid));
    else if (!QUIET.has(line.id)) steps.push(stepOf(line.name, at.count, at.goal, 0));
  }

  const [day, week] = [dayNumber(now), weekNumber(now)];
  const current = tasksAt(now);
  const newDay = tally.hands > 0 && before.playedOn < day;
  const forward = (task: Task, count: number): number => {
    const by = task.id === 'hands-100' ? tally.hands : task.id === 'days-4' ? Number(newDay) : tally.tasks.filter((id) => id === task.id).length;
    if (!by || count >= task.goal) return count;
    const next = Math.min(task.goal, count + by);
    const paid = next === task.goal ? TASK_RP[task.kind] : 0;
    rp += paid;
    if (paid || !QUIET.has(task.id)) steps.push(stepOf(task.text, next, task.goal, paid));
    return next;
  };
  const dayNow = before.day.n > day ? before.day : { n: day, count: forward(current.day, before.day.n === day ? before.day.count : 0) };
  const weekCounts = before.week.n === week ? before.week.counts : {};
  const weekNow = before.week.n > week ? before.week : { n: week, counts: Object.fromEntries(current.week.map((t) => [t.id, forward(t, weekCounts[t.id] ?? 0)])) };

  return {
    progress: {
      ...before,
      lines,
      day: dayNow,
      week: weekNow,
      playedOn: newDay ? day : before.playedOn,
      career: tally.career ? addCareer(before.career, tally.career) : before.career,
      weeks: tally.career ? addToWeek(before.weeks, tally.career, now) : before.weeks,
    },
    rp,
    steps,
  };
}

/** The season after a Competitive session. RP never fall below 0. */
export function addSession(before: SeasonProgress, rp: number, s: SessionResult, now: number): { progress: SeasonProgress; rp: number } {
  const c = before.competitive;
  const leaves = strikesInWindow(before.leaves, now);
  return {
    progress: {
      ...before,
      competitive: { sessions: c.sessions + 1, hands: c.hands + s.hands, netBb: Math.round((c.netBb + s.netBb) * 10) / 10 },
      leaves: s.early ? [...leaves, now] : leaves,
    },
    rp: Math.max(0, rp + s.rpDelta),
  };
}

const refillsOn = (p: SeasonProgress, now: number): number => (p.refills.n === dayNumber(now) ? p.refills.count : 0);

/** The season after chips were bought with RP. Null: not enough RP, or it costs more by now than the player agreed to. */
export function payRefill(before: SeasonProgress, rp: number, tier: CompetitiveTier, agreed: number, now: number): { progress: SeasonProgress; rp: number } | null {
  const done = refillsOn(before, now);
  const price = refillPrice(tier.id, done);
  if (price > agreed || !canPayRefill(tier, rp, price)) return null;
  return { progress: { ...before, refills: { n: dayNumber(now), count: done + 1 } }, rp: rp - price };
}

/** What the lobby gets of the signed-in account (GET /api/challenges). */
export interface ChallengeProgress {
  seasonId: string;
  rp: number;
  day: { id: string; count: number };
  dayEndsAt: number;
  week: Array<{ id: string; count: number }>;
  weekEndsAt: number;
  /** Wins of this season, missing = none. */
  season: Partial<Record<LineId, number>>;
  competitive: SeasonProgress['competitive'];
  leaves: number[];
  refillsToday: number;
  booked: string[];
}

export function progressView(p: SeasonProgress, rp: number, seasonId: string, now: number): ChallengeProgress {
  const { day, dayEndsAt, week, weekEndsAt } = tasksAt(now);
  const weekCounts = p.week.n === weekNumber(now) ? p.week.counts : {};
  return {
    seasonId,
    rp,
    day: { id: day.id, count: p.day.n === dayNumber(now) ? p.day.count : 0 },
    dayEndsAt,
    week: week.map((t) => ({ id: t.id, count: weekCounts[t.id] ?? 0 })),
    weekEndsAt,
    season: p.lines,
    competitive: p.competitive,
    leaves: strikesInWindow(p.leaves, now),
    refillsToday: refillsOn(p, now),
    booked: p.booked,
  };
}
