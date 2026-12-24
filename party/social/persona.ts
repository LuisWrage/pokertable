/**
 * Who a simulated player is away from the table: when they are around, what they have played, whether they say yes.
 *
 * Nothing is stored. Everything follows from the name, so whoever asks at whatever moment gets the same answer, a later
 * moment only adds to an earlier one, and a generated name works like one of the roster. The numbers fit what the bots
 * really do at the public tables (measured over 22,000 hands, `STYLE`).
 */
import { HANDBOOK, type Line } from '../../shared/challenges/handbook';
import { rankedSessions, SEASON_CAST, seasonFieldAt } from '../../shared/competitive/seasonField';
import { highestTierFor, type TierId } from '../../shared/competitive/tiers';
import { evaluateHand } from '../../shared/engine/pokerEngine';
import type { BestHand, Career } from '../../shared/social/career';
import type { Presence } from '../../shared/social/types';
import type { CardCode } from '../../shared/types/protocol';
import { dayNumber, startOfDay } from '../../shared/utils/germanTime';
import { normalOf, seededRandom } from '../../shared/utils/seededRandom';
import { balancing, type archetypes } from '../config/balancing.config';

const MINUTE = 60_000;
/** First day anybody can have played: the start of season 1. */
const FIRST_DAY = dayNumber(Date.UTC(2026, 7, 1));
/** The last of the roster joined so many days later, most of them towards the end. Nobody starts at 0 today. */
const JOINED_WITHIN_DAYS = 140;
const HANDS_PER_MINUTE = 0.9;
/** Time one ranked hand takes, for the place of a session in the day. */
const RANKED_HAND_MS = 40_000;

const keyOf = (name: string) => name.normalize('NFKC').toLowerCase();
const CAST = new Map(SEASON_CAST.map((n) => [keyOf(n), n]));

type Style = (typeof archetypes)[number];

/** Shares of all hands dealt; `sdWon` of the showdowns, `good` of the folds. */
const STYLE: Record<Style, { won: number; played: number; sd: number; sdWon: number; folds: number; good: number }> = {
  nit: { won: 0.185, played: 0.35, sd: 0.145, sdWon: 0.48, folds: 0.045, good: 0.85 },
  tag: { won: 0.225, played: 0.43, sd: 0.155, sdWon: 0.48, folds: 0.036, good: 0.88 },
  lag: { won: 0.27, played: 0.58, sd: 0.185, sdWon: 0.45, folds: 0.039, good: 0.86 },
  casual: { won: 0.245, played: 0.5, sd: 0.25, sdWon: 0.45, folds: 0.033, good: 0.81 },
};

/** How somebody plays. The same at every table (party/table/bots.ts). */
export function styleOf(name: string): Style {
  const { stylePct } = balancing.profiles;
  let target = seededRandom(`style:${keyOf(name)}`)() * 100;
  for (const style of Object.keys(stylePct) as Style[]) if ((target -= stylePct[style]) < 0) return style;
  return 'casual';
}

/* ---------- when they are around ---------- */

interface Stretch {
  from: number;
  to: number;
  /** Sits at a table. Otherwise only in the lobby, free for an invitation. */
  playing: boolean;
}

interface Habits {
  /** Share of days with an evening / a daytime visit. */
  evenings: number;
  days: number;
  /** When the evening usually begins, in minutes after midnight. */
  begins: number;
}

function habitsOf(key: string): Habits {
  const r = seededRandom(`habits:${key}`);
  // One in eight is a night owl.
  const begins = 1165 + normalOf(r) * 65 + (r() < 0.125 ? 170 : 0);
  return { evenings: 0.6 + r() * 0.35, days: 0.25 + r() * 0.4, begins: Math.min(1410, begins) };
}

/** One day of somebody, in minutes after midnight. An evening can last until the next morning. */
function dayPlan(key: string, habits: Habits, day: number): Stretch[] {
  const r = seededRandom(`day:${key}:${day}`);
  const plan: Stretch[] = [];
  const visit = (from: number, length: number) => {
    let playing = r() < 0.5;
    for (let at = from; at < from + length; playing = !playing) {
      const to = Math.min(from + length, at + (playing ? 15 + r() * 35 : 15 + r() * 45));
      plan.push({ from: at, to, playing });
      at = to;
    }
  };
  if (r() < habits.days) visit(420 + r() * 650, 40 + r() * 100);
  if (r() < habits.evenings) visit(Math.max((plan.at(-1)?.to ?? 1000) + 20, habits.begins + normalOf(r) * 25), 130 + r() * 150);
  return plan;
}

/** The ranked sessions of a day are the same all day long. */
const sessions = new Map<string, { day: number; list: ReturnType<typeof rankedSessions> }>();
function sessionsOf(key: string, now: number) {
  const name = CAST.get(key);
  if (!name) return [];
  const day = dayNumber(now);
  let known = sessions.get(key);
  if (known?.day !== day) sessions.set(key, known = { day, list: rankedSessions(name, now) });
  return known.list;
}

/** Where somebody is while no room has them at a table. */
export function presenceOf(name: string, now: number): Presence {
  const key = keyOf(name);
  if (sessionsOf(key, now).some((s) => s.endsAt > now && s.endsAt - s.hands * RANKED_HAND_MS <= now)) return 'table';
  const habits = habitsOf(key);
  const today = dayNumber(now);
  for (const day of [today - 1, today]) {
    const minute = (now - startOfDay(day)) / MINUTE;
    const here = dayPlan(key, habits, day).find((s) => s.from <= minute && minute < s.to);
    if (here) return here.playing ? 'table' : 'online';
  }
  return 'offline';
}

/** The next moment somebody is around: `now` for somebody who already is. */
export function nextAround(name: string, now: number): number {
  if (presenceOf(name, now) !== 'offline') return now;
  const key = keyOf(name);
  const habits = habitsOf(key);
  for (let day = dayNumber(now); ; day++) {
    const dawn = startOfDay(day);
    const next = dayPlan(key, habits, day).find((s) => dawn + s.from * MINUTE > now);
    if (next) return Math.ceil(dawn + next.from * MINUTE);
  }
}

/* ---------- what they have played ---------- */

function handsOf(key: string, now: number): number {
  const joined = FIRST_DAY + Math.floor(Math.sqrt(seededRandom(`joined:${key}`)()) * JOINED_WITHIN_DAYS);
  const habits = habitsOf(key);
  const today = dayNumber(now);
  const minute = (now - startOfDay(today)) / MINUTE;
  let minutes = 0;
  for (let day = Math.min(joined, today); day <= today; day++) {
    const until = minute + (today - day) * 24 * 60;
    for (const s of dayPlan(key, habits, day)) if (s.playing) minutes += Math.max(0, Math.min(s.to, until) - s.from);
  }
  const ranked = sessionsOf(key, now).reduce((n, s) => n + (s.endsAt <= now ? s.hands : 0), 0);
  return ranked + Math.floor(minutes * HANDS_PER_MINUTE);
}

const RANKS = [...'AKQJT98765432'];

/** Five cards that make this hand, others for every player. */
function dealt(line: Line, r: () => number): CardCode[] {
  const shape = line.cards!;
  const places = [...new Set(shape.map((c) => c[0]!))];
  const inARow = line.id === 'straight' || line.id === 'straightFlush' || line.id === 'royalFlush';
  const draw = (from: string[], n: number) => {
    const rest = [...from];
    return Array.from({ length: n }, () => rest.splice(Math.floor(r() * rest.length), 1)[0]!);
  };
  const high = (list: string[]) => [...list].sort((a, b) => RANKS.indexOf(a) - RANKS.indexOf(b));
  let ranks: string[];
  if (inARow) {
    const top = line.id === 'royalFlush' ? 0 : 1 + Math.floor(r() * 8);
    ranks = RANKS.slice(top, top + 5);
  } else if (line.id === 'flush') {
    do ranks = high(draw(RANKS, 5)); while (RANKS.indexOf(ranks[4]!) - RANKS.indexOf(ranks[0]!) === 4 || ranks.join('') === 'A5432');
  } else {
    // The made ranks first, then the others, highest first. Two pairs begin with the higher one.
    const made = new Set(shape.slice(0, line.made).map((c) => c[0]!)).size;
    const drawn = draw(RANKS, places.length);
    ranks = [...(line.id === 'twoPair' ? high(drawn.slice(0, made)) : drawn.slice(0, made)), ...high(drawn.slice(made))];
  }
  const suits = draw([...'SHDC'], 4);
  return shape.map((c) => `${ranks[places.indexOf(c[0]!)]}${suits['SHDC'.indexOf(c[1]!)]}` as CardCode);
}

/** The strongest hand anybody would have won with after so many hands: each kind comes as often as it does at the tables. */
function bestHandOf(key: string, hands: number): BestHand | null {
  for (const line of [...HANDBOOK].reverse()) {
    const r = seededRandom(`best:${key}:${line.id}`);
    if (hands < 1 - Math.log(1 - r()) * line.oneIn!) continue;
    const cards = dealt(line, r);
    return { cards, score: evaluateHand(cards).score };
  }
  return null;
}

/** Records come fast at first and rarely later on. */
function biggestPotOf(key: string, hands: number): number {
  const r = seededRandom(`pot:${key}`);
  let pot = 0;
  for (let at = 6 + r() * 8, next = 12 + r() * 14; at <= hands && next < 420; at *= 1.7 + r() * 2.6) {
    pot = Math.round(next);
    next *= 1.15 + r() * 0.45;
  }
  return pot;
}

export function careerOf(name: string, now: number): Career {
  const key = keyOf(name);
  const hands = handsOf(key, now);
  const style = STYLE[styleOf(name)];
  const r = seededRandom(`rates:${key}`);
  const near = (rate: number, spread: number) => rate * (1 + (r() * 2 - 1) * spread);
  const count = (of: number, rate: number) => Math.floor(of * rate);
  const showdowns = count(hands, near(style.sd, 0.18));
  const folds = count(hands, near(style.folds, 0.25));
  return {
    hands,
    showdowns,
    folds,
    won: count(hands, near(style.won, 0.12)),
    played: count(hands, near(style.played, 0.12)),
    showdownsWon: count(showdowns, near(style.sdWon, 0.13)),
    goodFolds: count(folds, near(style.good, 0.08)),
    potBb: biggestPotOf(key, hands),
    best: bestHandOf(key, hands),
  };
}

/** RP of this season, the same as in the Rangliste. Null for somebody who has not played a ranked hand. */
export function rankPointsOf(name: string, now: number): number | null {
  const listed = CAST.get(keyOf(name));
  return seasonFieldAt(now).find((p) => p.name === listed)?.rp ?? null;
}

/**
 * For somebody met at a Competitive table who is not on the list: RP of the league that plays there. `floor` is what
 * the table takes, null away from Competitive.
 */
export function rankPointsAbove(name: string, floor: number | null): number | null {
  return floor === null ? null : floor + Math.max(1, Math.floor(seededRandom(`rank:${keyOf(name)}`)() * 240));
}

/**
 * Whether somebody of the roster sits down at a table now: 0 comes first (their friends see them at a table anyway),
 * then 1, null not at all. At a Competitive table only the league it is made for plays (luis, 2026-12-24), so nobody
 * in Bronze meets Gold there.
 */
export function turnFor(name: string, tier: TierId | null, now: number): number | null {
  if (tier) {
    const rp = rankPointsOf(name, now);
    if (rp === null || highestTierFor(rp).id !== tier) return null;
  }
  const at = presenceOf(name, now);
  return at === 'offline' ? null : at === 'table' ? 0 : 1;
}

/* ---------- what they answer ---------- */

/** Share of requests and invitations somebody accepts (luis, 2026-12-24: between 60 and 70 in 100). */
export const YES_SHARE = 0.65;

const within = ([lo, hi]: readonly [number, number], r: () => number) => lo + r() * (hi - lo);

/** When a friend request gets its answer. `together`: both sit at the same table. */
export function answersRequestAt(name: string, now: number, together: boolean, r: () => number): number {
  if (together) return now + within([6_000, 40_000], r);
  const around = nextAround(name, now);
  return around + (around === now ? within([15_000, 4 * MINUTE], r) : within([MINUTE, 12 * MINUTE], r));
}

/** When an invitation to a table gets its answer. Only somebody who is around gets one. */
export const answersInviteAt = (now: number, r: () => number): number => now + within([4_000, 18_000], r);
