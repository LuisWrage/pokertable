/**
 * Reproducible drift study for draft-tanh-v1 (local simulation only, never touches live data).
 *
 * Model: a population of humans with a hidden skill edge plays 6-max ranked tables. Each hand two or three
 * players contest a pot whose size is log-normal in BB (blinds alone otherwise), the winner is drawn with weight
 * exp(skill). Chips are exactly zero-sum per hand. After every hand each seated player leaves with probability
 * `exitPct` (closing a partial block via RatingEngine.exit) and is replaced by a waiting player. Everything runs
 * through the real RatingEngine, so block cuts, K schedule and rounding are the production ones.
 */
import { balancing } from '../../party/config/balancing.config';
import { roundHalfAway } from '../../party/rating/stats';
import { type OpenMember, expectation, kFactor, softReset, RatingEngine, SEASON_ANCHOR_MS, START_MILLI, type RatingHandInput } from '../../party/rating/rating';
import { nextFloat, type RngState } from '../../shared/utils/seededRandom';
import { nextGaussian, rngState } from '../../party/simulation/rng';

export interface DriftOptions {
  seed: number;
  players: number;
  tables: number;
  /** Number of dealt hands per table. */
  handsPerTable: number;
  /** Probability (0..1) that a seated player leaves after a hand. */
  exitPct: number;
  /** SD of the hidden skill (log-weight of winning a contested pot). 0 = identical players. */
  skillSd: number;
  checkpoints: number;
}

interface DriftCheckpoint { tableHands: number; rated: number; meanMilli: number; sdMilli: number; minMilli: number; maxMilli: number }

export interface DriftReport {
  options: DriftOptions;
  tableHands: number;
  playerHands: number;
  exits: number;
  blocksPosted: number;
  checkpoints: DriftCheckpoint[];
  /** Final mean rating minus the start rating, in points. */
  driftPoints: number;
  /** Final population standard deviation, in points. */
  sdPoints: number;
  /** Player with the largest |rating - 1200|. */
  maxOutlier: { playerId: string; points: number; skill: number; hands: number };
  /** Pearson correlation of hidden skill and final rating (only meaningful when skillSd > 0). */
  skillCorrelation: number | null;
  /** Sum of all chip results; must be exactly 0. */
  chipBalance: number;
}

export const DEFAULT_DRIFT: DriftOptions = {
  seed: 20270101, players: 240, tables: 30, handsPerTable: 1500, exitPct: 0.02, skillSd: 0.35, checkpoints: 6,
};

const BB = 100;
const STACK = 100 * BB;

function pick<T>(rng: RngState, list: T[]): T {
  return list[Math.floor(nextFloat(rng) * list.length)]!;
}

function stats(values: number[]) {
  const n = values.length;
  const mean = values.reduce((s, v) => s + v, 0) / n;
  const sd = Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / n);
  return { mean, sd, min: Math.min(...values), max: Math.max(...values) };
}

function correlation(xs: number[], ys: number[]): number | null {
  const a = stats(xs), b = stats(ys);
  if (a.sd === 0 || b.sd === 0) return null;
  return xs.reduce((s, x, i) => s + (x - a.mean) * (ys[i]! - b.mean), 0) / (xs.length * a.sd * b.sd);
}

export type Variant = 'baseline' | 'reset' | 'bias' | 'symmetric';

// Simulation-only override. Each pair books the exact same milli-points with opposite signs.
// Different block closing times affect only when a credit is visible, not total supply.
class StudyEngine extends RatingEngine {
  private credits = new Map<string, number>();
  constructor(private variant: Variant) { super(); }

  override applyHand(hand: RatingHandInput) {
    if (this.variant === 'symmetric') {
      const seats = hand.players.map(p => {
        const rating = this.ratingOf(p.playerId);
        const state = this.get(p.playerId);
        return { id: p.playerId, rating, net: (p.endChips - p.startChips) / hand.bigBlind,
          k: state?.open?.k ?? kFactor(state?.ratedHands ?? 0, rating) };
      });
      const { bbPerHandScale, blockHands } = balancing.rating;
      for (const [i, a] of seats.entries()) for (const b of seats.slice(i + 1)) {
        const result = (1 + Math.tanh((a.net - b.net) / bbPerHandScale)) / 2;
        const change = roundHalfAway(1000 * Math.min(a.k,b.k) * (result - expectation(a.rating, b.rating))
          / (blockHands * (seats.length - 1)));
        for (const [id, delta] of [[a.id, change], [b.id, -change]] as const) {
          const key = hand.eventId + ':' + id;
          this.credits.set(key, (this.credits.get(key) ?? 0) + delta);
        }
      }
    }
    return super.applyHand(hand);
  }

  protected override scoreBlock(id: string, k: number, members: readonly OpenMember[]) {
    if (this.variant !== 'symmetric') return super.scoreBlock(id, k, members) + (this.variant === 'bias' ? 9 * members.length : 0);
    return members.reduce((sum, m) => {
      const key = m.eventId + ':' + id;
      const credit = this.credits.get(key);
      if (credit === undefined) throw Error('missing paired transfer');
      this.credits.delete(key);
      return sum + credit;
    }, 0);
  }
}

export function simulateDrift(input: Partial<DriftOptions> = {}, study?: Variant): DriftReport & { resetDrift?: number } {
  const o: DriftOptions = { ...DEFAULT_DRIFT, ...input };
  if (o.players < o.tables * 6) throw new Error('need at least 6 players per table');
  const rng = rngState(o.seed);
  const engine = study ? new StudyEngine(study) : new RatingEngine();
  const ids = Array.from({ length: o.players }, (_, i) => `h${String(i).padStart(4, '0')}`);
  const skill = new Map(ids.map(id => [id, nextGaussian(rng) * o.skillSd]));
  const handsOf = new Map(ids.map(id => [id, 0]));
  const waiting = [...ids];
  const tables: string[][] = Array.from({ length: o.tables }, () => {
    const seats: string[] = [];
    for (let s = 0; s < 6; s++) seats.push(waiting.splice(Math.floor(nextFloat(rng) * waiting.length), 1)[0]!);
    return seats;
  });

  let clock = SEASON_ANCHOR_MS + 3_600_000;
  let tableHands = 0, playerHands = 0, exits = 0, blocksPosted = 0, chipBalance = 0;
  const checkpoints: DriftCheckpoint[] = [];
  const every = Math.max(1, Math.floor(o.handsPerTable / o.checkpoints));

  const snapshot = () => {
    const ratings = engine.allPlayers().map(p => p.ratingMilli);
    const s = ratings.length ? stats(ratings) : { mean: START_MILLI, sd: 0, min: START_MILLI, max: START_MILLI };
    checkpoints.push({ tableHands, rated: ratings.length, meanMilli: Math.round(s.mean), sdMilli: Math.round(s.sd),
      minMilli: s.min, maxMilli: s.max });
  };

  for (let h = 0; h < o.handsPerTable; h++) {
    for (let t = 0; t < tables.length; t++) {
      const seats = tables[t]!;
      clock += 1000;
      const net = new Map(seats.map(id => [id, 0]));
      const button = h % 6;
      const sb = seats[(button + 1) % 6]!, bbSeat = seats[(button + 2) % 6]!;
      const contestants = new Set<string>();
      const contested = nextFloat(rng) < 0.85;
      if (contested) {
        const count = nextFloat(rng) < 0.7 ? 2 : 3;
        while (contestants.size < count) contestants.add(pick(rng, seats));
        // log-normal pot share per contestant, median ~4 BB, heavy right tail, capped at the stack
        const each = Math.min(STACK, Math.max(BB, Math.round(BB * Math.exp(Math.log(4) + 1.1 * nextGaussian(rng)))));
        for (const id of contestants) net.set(id, net.get(id)! - each);
      }
      // blinds not already covered by a contestant's commitment
      if (!contestants.has(sb)) net.set(sb, net.get(sb)! - BB / 2);
      if (!contestants.has(bbSeat)) net.set(bbSeat, net.get(bbSeat)! - BB);
      const pot = -[...net.values()].reduce((s, v) => s + v, 0);
      const pool = contested ? [...contestants] : [bbSeat];
      const weights = pool.map(id => Math.exp(skill.get(id)!));
      let r = nextFloat(rng) * weights.reduce((s, w) => s + w, 0);
      let winner = pool[pool.length - 1]!;
      for (let i = 0; i < pool.length; i++) { if ((r -= weights[i]!) < 0) { winner = pool[i]!; break; } }
      net.set(winner, net.get(winner)! + pot);

      tableHands += 1;
      const hand: RatingHandInput = {
        eventId: `d${t}-${h}`, pool: 'ranked', startedMs: clock, settledMs: clock + 500, bigBlind: BB,
        serverConfirmed: true,
        players: seats.map(id => ({ playerId: id, kind: 'human', startChips: STACK, endChips: STACK + net.get(id)! })),
      };
      for (const id of seats) { chipBalance += net.get(id)!; handsOf.set(id, handsOf.get(id)! + 1); }
      playerHands += seats.length;
      for (const fx of engine.applyHand(hand).effects) if (fx.type === 'blockPosted') blocksPosted += 1;

      for (let s = 0; s < 6; s++) {
        if (nextFloat(rng) >= o.exitPct) continue;
        const leaving = seats[s]!;
        blocksPosted += engine.exit(leaving, clock + 600).filter(f => f.type === 'blockPosted').length;
        exits += 1;
        waiting.push(leaving);
        seats[s] = waiting.splice(Math.floor(nextFloat(rng) * waiting.length), 1)[0]!;
      }
    }
    if ((h + 1) % every === 0 || h === o.handsPerTable - 1) snapshot();
  }

  // Same cut for all four runs. Keep the defaults when no study was requested.
  if (study) for (const id of ids) blocksPosted += engine.exit(id, clock + 700).filter(f => f.type === 'blockPosted').length;
  const finals = engine.allPlayers().map(p => ({ id: p.playerId, milli: p.ratingMilli }));
  const s = stats(finals.map(f => f.milli));
  const afterReset = finals.map(f => softReset(f.milli));
  if (study === 'reset') {
    // Redistribute the integral rounding remainder in stable player order.
    let budget = afterReset.reduce((sum, value) => sum + START_MILLI - value, 0);
    for (let i=0; i<afterReset.length; i++) {
      const add = Math.trunc(budget / (afterReset.length - i));
      afterReset[i] = afterReset[i]! + add;
      budget -= add;
    }
  }
  const outlier = finals.reduce((best, f) => (Math.abs(f.milli - START_MILLI) > Math.abs(best.milli - START_MILLI) ? f : best));
  return {
    ...(study ? { resetDrift: (stats(afterReset).mean - START_MILLI) / 1000 } : {}),
    options: o, tableHands, playerHands, exits, blocksPosted, checkpoints,
    driftPoints: (s.mean - START_MILLI) / 1000,
    sdPoints: s.sd / 1000,
    maxOutlier: { playerId: outlier.id, points: outlier.milli / 1000, skill: skill.get(outlier.id)!, hands: handsOf.get(outlier.id)! },
    skillCorrelation: o.skillSd > 0 ? correlation(finals.map(f => skill.get(f.id)!), finals.map(f => f.milli)) : null,
    chipBalance,
  };
}
