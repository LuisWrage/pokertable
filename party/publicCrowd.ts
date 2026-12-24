/**
 * How a public table created by a player fills up (luis, 2026-12-21): slowly at first, often to the last chair,
 * sometimes only with one guest, and people who sit down stay for a good number of hands.
 *
 * Pure rules, all numbers in `balancing.publicCrowd`. The room owns the timers (party/pokerTable.ts).
 */
import type { Rng } from '../shared/engine/botBrain';
import { between } from './botProfile';
import { balancing } from './config/balancing.config';
import { activityFactor } from './simulation/scheduler';

const cfg = balancing.publicCrowd;
export type CrowdLevel = keyof typeof cfg.gapSeconds;

export interface Crowd {
  level: CrowdLevel;
  /** Occupied chairs (people included) up to which guests keep arriving. */
  target: number;
  /** Hand number at which the table's demand is drawn again. */
  redrawAtHand: number;
}

function pick<T extends string>(weights: Readonly<Record<T, number>>, rng: Rng): T {
  const entries = Object.entries(weights) as Array<[T, number]>;
  let r = rng() * entries.reduce((sum, [, w]) => sum + w, 0);
  for (const [key, w] of entries) if ((r -= w) < 0) return key;
  return entries[entries.length - 1]![0];
}

/** Demand by time of day (Europe/Berlin): evenings are busy, the small hours are quiet. */
export function drawCrowd(seats: number, now: number, hand: number, rng: Rng): Crowd {
  const activity = activityFactor(now);
  const level = pick<CrowdLevel>(activity >= 1 ? cfg.demandPct.peak : activity <= 0.2 ? cfg.demandPct.night : cfg.demandPct.day, rng);
  const half = Math.ceil(seats / 2);
  const target = level === 'busy' ? (rng() * 100 < cfg.busyFullPct ? seats : seats - 1)
    : level === 'normal' ? between([Math.min(half + 1, seats), Math.max(seats - 1, Math.min(half + 1, seats))], rng)
    : between([2, Math.max(2, half)], rng);
  return { level, target: Math.min(seats, Math.max(2, target)), redrawAtHand: hand + between(cfg.redrawHands, rng) };
}

/** Pause until the next guest: random like real arrivals (exponential), a little longer the fuller the table is. */
export function arrivalDelayMs(crowd: Crowd, occupied: number, seats: number, hand: number, rng: Rng): number {
  const mean = cfg.gapSeconds[crowd.level] * (1 + (cfg.fullerSlowdown * occupied) / seats) * (hand > cfg.settledAfterHands ? cfg.refillSlowdown : 1);
  const drawn = -Math.log(1 - Math.min(rng(), 0.999)) * mean;
  const longest = occupied <= 1 ? cfg.firstGuestMaxSeconds : mean * 3;
  return Math.round(Math.min(longest, Math.max(cfg.minGapSeconds, drawn)) * 1000);
}

/** Now and then somebody follows right behind (two sit down almost together), never as the very first arrival. */
export function followsClosely(occupied: number, rng: Rng): boolean {
  return occupied >= 3 && rng() * 100 < cfg.pairPct;
}

export function pairDelayMs(rng: Rng): number {
  return between(cfg.pairDelayMs, rng);
}

/** Hands a guest plays before getting up. Leaving early is rare. */
export function drawStayHands(rng: Rng): number {
  return between(cfg.stayHands[pick(cfg.stayPct, rng)], rng);
}

/** After a hand: does this guest get up? A busted guest often buys in again (the room refills the stack). */
export function guestLeaves(g: { hands: number; handLimit: number; stack: number; startingStack: number; rebuys: number }, rng: Rng): boolean {
  if (g.stack <= 0) return g.rebuys >= cfg.rebuyPct.length || rng() * 100 >= cfg.rebuyPct[g.rebuys]!;
  if (g.hands >= g.handLimit) return true;
  return g.stack >= cfg.bigWinStacks * g.startingStack && rng() * 100 < cfg.bigWinLeavePct;
}
