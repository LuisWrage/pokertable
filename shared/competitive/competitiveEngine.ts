/**
 * Pure, deterministic competitive rules (RP, early-leave penalties, ratholing floor, daily reload).
 * Used by the server room AND the client (exit dialog preview, lobby), and unit-tested in
 * tests/competitiveEngine.test.ts. No I/O, no clock: every time value comes in as a parameter.
 */
import type { CompetitiveTier, TierId } from './tiers';

export const NET_BB_CAP = 120;
export const RP_PER_BB = 0.5;
export const STRIKE_WINDOW_MS = 24 * 60 * 60 * 1000;
export const SECOND_STRIKE_LOCK_MS = 5 * 60 * 1000;
export const THIRD_STRIKE_FACTOR = 1.5;
export const RATHOLING_WINDOW_MS = 30 * 60 * 1000;
export const DAILY_RELOAD_THRESHOLD = 1_000;
export const DAILY_RELOAD_AMOUNT = 1_500;
export const DAILY_RELOAD_COOLDOWN_MS = 24 * 60 * 60 * 1000;
/** Fewer active players than this: leaving is always penalty-free (table is breaking up). */
export const MIN_ACTIVE_PLAYERS_FOR_PENALTY = 3;

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/** Avoids "-0" leaking into UI strings and equality checks. */
function noNegZero(n: number): number {
  return n === 0 ? 0 : n;
}

/**
 * RP for one session block: big blinds (capped at ±120 BB against cooler outliers), 0.5 RP per BB, times the tier
 * multiplier. What the best moment of the session was worth counts in full, and every big blind lost after it takes
 * only `lossMultiplier` of that: at 0.5, a stack won and lost again still leaves half of its RP.
 * `bestNetChips` is the highest net result after a hand so far (0 = never ahead).
 */
export function calculateSessionRpDelta(
  netChips: number,
  bigBlind: number,
  tier: Pick<CompetitiveTier, 'rpMultiplier' | 'lossMultiplier'>,
  bestNetChips = 0,
): number {
  if (!(bigBlind > 0) || !Number.isFinite(netChips)) return 0;
  const netBB = clamp(netChips / bigBlind, -NET_BB_CAP, NET_BB_CAP);
  const bestBB = clamp(Math.max(netChips, bestNetChips) / bigBlind, 0, NET_BB_CAP);
  const countedBB = bestBB - (bestBB - netBB) * tier.lossMultiplier;
  return noNegZero(Math.round(countedBB * RP_PER_BB * tier.rpMultiplier));
}

export type PenaltySeverity = 'none' | 'warning_first' | 'lock_5m' | 'ranking_warning';

export interface EarlyLeaveInput {
  tier: Pick<CompetitiveTier, 'leaveRpPenalty'>;
  commitmentFulfilled: boolean;
  isBroke: boolean;
  activePlayersCount: number;
  /** Early leaves already counted in the rolling 24h window (before this one). */
  strikesInLast24h: number;
  /** Session RP earned so far (may be negative). */
  escrowRp: number;
  currentRp: number;
}

export interface EarlyLeaveResult {
  penaltyApplied: boolean;
  /** Strikes in the 24h window after this exit (unchanged when penalty-free). */
  nextStrikeCount: number;
  /** RP credited from the escrow (positive escrow forfeits on a penalty; a negative one always counts). */
  escrowCredited: number;
  /** Positive escrow that was forfeited. */
  escrowForfeited: number;
  rpDeduction: number;
  /** Total RP change applied to the profile (escrow credit minus deduction, floored so RP never drops below 0). */
  rpDelta: number;
  nextRp: number;
  lockDurationMs: number;
  severity: PenaltySeverity;
}

/** Penalty-free exit: commitment met, broke, or the table is breaking up (< 3 active players). */
export function isPenaltyFreeExit(input: Pick<EarlyLeaveInput, 'commitmentFulfilled' | 'isBroke' | 'activePlayersCount'>): boolean {
  return input.commitmentFulfilled || input.isBroke || input.activePlayersCount < MIN_ACTIVE_PLAYERS_FOR_PENALTY;
}

/** Strike escalation: 1st leave = RP penalty only, 2nd = RP penalty + exactly 5 min lock, 3rd+ = 1.5× RP, no lock. */
export function strikeConsequence(tier: Pick<CompetitiveTier, 'leaveRpPenalty'>, nextStrikeCount: number): {
  rpDeduction: number;
  lockDurationMs: number;
  severity: Exclude<PenaltySeverity, 'none'>;
} {
  if (nextStrikeCount <= 1) return { rpDeduction: tier.leaveRpPenalty, lockDurationMs: 0, severity: 'warning_first' };
  if (nextStrikeCount === 2) return { rpDeduction: tier.leaveRpPenalty, lockDurationMs: SECOND_STRIKE_LOCK_MS, severity: 'lock_5m' };
  return { rpDeduction: Math.round(tier.leaveRpPenalty * THIRD_STRIKE_FACTOR), lockDurationMs: 0, severity: 'ranking_warning' };
}

export function evaluateEarlyLeavePenalty(input: EarlyLeaveInput): EarlyLeaveResult {
  const strikes = Math.max(0, Math.floor(input.strikesInLast24h));
  const currentRp = Math.max(0, input.currentRp);
  if (isPenaltyFreeExit(input)) {
    const nextRp = Math.max(0, currentRp + input.escrowRp);
    return {
      penaltyApplied: false,
      nextStrikeCount: strikes,
      escrowCredited: input.escrowRp,
      escrowForfeited: 0,
      rpDeduction: 0,
      rpDelta: nextRp - currentRp,
      nextRp,
      lockDurationMs: 0,
      severity: 'none',
    };
  }
  const nextStrikeCount = strikes + 1;
  // Winnings in escrow are forfeited; a negative session result is never forgiven.
  const escrowCredited = noNegZero(Math.min(0, input.escrowRp));
  const escrowForfeited = Math.max(0, input.escrowRp);
  const { rpDeduction, lockDurationMs, severity } = strikeConsequence(input.tier, nextStrikeCount);
  const nextRp = Math.max(0, currentRp + escrowCredited - rpDeduction);
  return {
    penaltyApplied: true,
    nextStrikeCount,
    escrowCredited,
    escrowForfeited,
    rpDeduction,
    rpDelta: nextRp - currentRp,
    nextRp,
    lockDurationMs,
    severity,
  };
}

/** Rolling 24h strike window. */
export function strikesInWindow(timestamps: readonly number[], now: number): number[] {
  return timestamps.filter((t) => t <= now && now - t < STRIKE_WINDOW_MS);
}

/* ------------------------------------------------------------------------------------------ */
/* Ratholing                                                                                   */
/* ------------------------------------------------------------------------------------------ */

export interface RatholingLock {
  minBuyIn: number;
  expiresAt: number;
}

export type RatholingLocks = Partial<Record<TierId, RatholingLock>>;

/**
 * A penalty-free exit with a profit (`exitStack > buyIn`) sets a 30-minute floor for the next buy-in in this tier:
 * at least the exit stack (within the tier's buy-in range). Returns null when no floor applies.
 */
export function createRatholingLock(
  tier: Pick<CompetitiveTier, 'minBuyIn' | 'maxBuyIn'>,
  exitStack: number,
  buyIn: number,
  now: number,
): RatholingLock | null {
  if (!(exitStack > buyIn)) return null;
  return { minBuyIn: Math.min(tier.maxBuyIn, Math.max(tier.minBuyIn, Math.floor(exitStack))), expiresAt: now + RATHOLING_WINDOW_MS };
}

/** Effective minimum buy-in of a tier right now (tier minimum, or the active ratholing floor). */
export function calculateRatholingMinBuyIn(
  tier: Pick<CompetitiveTier, 'id' | 'minBuyIn' | 'maxBuyIn'>,
  ratholingRecords: RatholingLocks,
  now: number,
): number {
  const lock = ratholingRecords[tier.id];
  if (!lock || lock.expiresAt <= now) return tier.minBuyIn;
  return Math.min(tier.maxBuyIn, Math.max(tier.minBuyIn, lock.minBuyIn));
}

/* ------------------------------------------------------------------------------------------ */
/* Daily reload                                                                                */
/* ------------------------------------------------------------------------------------------ */

export function canClaimDailyReload(bankroll: number, lastReloadAt: number | null, now: number): boolean {
  if (bankroll >= DAILY_RELOAD_THRESHOLD) return false;
  return lastReloadAt === null || now - lastReloadAt >= DAILY_RELOAD_COOLDOWN_MS;
}

/** Bankroll after a granted reload: topped up to 1,500 chips. */
export function applyDailyReload(bankroll: number): number {
  return Math.max(bankroll, DAILY_RELOAD_AMOUNT);
}

/** Milliseconds until the next reload may be claimed (0 = now). */
export function msUntilDailyReload(lastReloadAt: number | null, now: number): number {
  if (lastReloadAt === null) return 0;
  return Math.max(0, lastReloadAt + DAILY_RELOAD_COOLDOWN_MS - now);
}

/* ------------------------------------------------------------------------------------------ */
/* Orbit commitment                                                                            */
/* ------------------------------------------------------------------------------------------ */

/** AFK bookkeeping at the end of a hand: two timeout hands in a row mark the seat AFK. */
export const AFK_TIMEOUT_HANDS = 2;
export function nextTimeoutHands(prev: number, hadTimeoutThisHand: boolean): number {
  return hadTimeoutThisHand ? prev + 1 : 0;
}

/** A strict majority of the active, non-AFK players. */
export function kickVotesNeeded(activeNonAfkCount: number): number {
  return Math.floor(Math.max(0, activeNonAfkCount) / 2) + 1;
}

export function hasKickMajority(votes: number, activeNonAfkCount: number): boolean {
  return activeNonAfkCount > 0 && votes > activeNonAfkCount / 2;
}
