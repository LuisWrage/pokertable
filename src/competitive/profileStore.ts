/**
 * Competitive profile (bankroll, RP, strikes, locks) of this browser (localStorage), behind an exchangeable repository.
 *
 * RP, sessions and early leaves belong to the account: the server counts them (worker/seasonBook.ts) and decides with
 * its own numbers; what stands here is the copy the lobby shows (`adoptStanding`). Bankroll, locks and the open buy-in
 * exist here only, so a player can change them by hand: nothing that is worth money may depend on them.
 */
import {
  applyDailyReload,
  canClaimDailyReload,
  createRatholingLock,
  DAILY_RELOAD_COOLDOWN_MS,
  DAILY_RELOAD_THRESHOLD,
  strikesInWindow,
  type RatholingLocks,
} from './competitiveEngine';
import type { ChallengeProgress } from '../challenges/progress';
import { seasonAt } from './season';
import { getTier, isTierId, type TierId } from './tiers';
import type { CompetitiveSessionSettlement } from '../types/protocol';
import { readObject, type KeyValueStorage } from '../utils/browserStorage';

export const PROFILE_STORAGE_KEY = 'kyoto_competitive_profile_v1';
export const START_BANKROLL = 5_000;
const MAX_BOOKED = 20;

export interface CompetitiveOpenSession {
  roomCode: string;
  tierId: TierId;
  buyIn: number;
  startedAt: number;
}

export interface CompetitiveProfile {
  playerId: string;
  displayName: string;
  bankroll: number;
  lastDailyReloadAt: number | null;
  rp: number;
  seasonId: string;
  sessionsPlayed: number;
  handsPlayed: number;
  netBbTotal: number;
  /** Early leaves in the last 24h (filtered on every read / write). */
  earlyLeaveTimestamps: number[];
  competitiveLockedUntil: number | null;
  ratholingLocks: RatholingLocks;
  /** Buy-in that left the bankroll for a table whose settlement has not arrived yet. */
  openSession: CompetitiveOpenSession | null;
  /** Ids of the last booked settlements, newest last. */
  bookedSettlements: string[];
  /** Cosmetic-shop currency (shown only; nothing earns or spends it yet). */
  coins: number;
}

export interface CompetitiveProfileRepository {
  load(): CompetitiveProfile;
  save(profile: CompetitiveProfile): void;
}

function newId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `cp-${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
}

export function createDefaultProfile(displayName = ''): CompetitiveProfile {
  return {
    playerId: newId(),
    displayName,
    bankroll: START_BANKROLL,
    lastDailyReloadAt: null,
    rp: 0,
    seasonId: seasonAt(Date.now()).id,
    sessionsPlayed: 0,
    handsPlayed: 0,
    netBbTotal: 0,
    earlyLeaveTimestamps: [],
    competitiveLockedUntil: null,
    ratholingLocks: {},
    openSession: null,
    bookedSettlements: [],
    coins: 0,
  };
}

const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** Repairs a stored (possibly older / hand-edited) profile into a valid one. */
export function normalizeProfile(raw: unknown, now: number): CompetitiveProfile {
  const base = createDefaultProfile();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<CompetitiveProfile>;
  const locks: RatholingLocks = {};
  if (r.ratholingLocks && typeof r.ratholingLocks === 'object') {
    for (const [k, v] of Object.entries(r.ratholingLocks)) {
      if (isTierId(k) && v && typeof v === 'object' && num(v.expiresAt, 0) > now) locks[k] = { minBuyIn: num(v.minBuyIn, 0), expiresAt: num(v.expiresAt, 0) };
    }
  }
  const lockedUntil = r.competitiveLockedUntil ?? null;
  return {
    playerId: typeof r.playerId === 'string' && r.playerId ? r.playerId : base.playerId,
    displayName: typeof r.displayName === 'string' ? r.displayName.slice(0, 18) : '',
    bankroll: Math.max(0, Math.floor(num(r.bankroll, START_BANKROLL))),
    lastDailyReloadAt: r.lastDailyReloadAt === null || r.lastDailyReloadAt === undefined ? null : num(r.lastDailyReloadAt, 0),
    rp: Math.max(0, Math.floor(num(r.rp, 0))),
    seasonId: typeof r.seasonId === 'string' ? r.seasonId : base.seasonId,
    sessionsPlayed: Math.max(0, Math.floor(num(r.sessionsPlayed, 0))),
    handsPlayed: Math.max(0, Math.floor(num(r.handsPlayed, 0))),
    netBbTotal: num(r.netBbTotal, 0),
    earlyLeaveTimestamps: strikesInWindow(Array.isArray(r.earlyLeaveTimestamps) ? r.earlyLeaveTimestamps.filter((t): t is number => typeof t === 'number') : [], now),
    competitiveLockedUntil: typeof lockedUntil === 'number' && lockedUntil > now ? lockedUntil : null,
    ratholingLocks: locks,
    openSession:
      r.openSession && typeof r.openSession === 'object' && typeof r.openSession.roomCode === 'string' && isTierId(r.openSession.tierId)
        ? {
            roomCode: r.openSession.roomCode,
            tierId: r.openSession.tierId,
            buyIn: Math.max(0, Math.floor(num(r.openSession.buyIn, 0))),
            startedAt: num(r.openSession.startedAt, now),
          }
        : null,
    bookedSettlements: Array.isArray(r.bookedSettlements) ? r.bookedSettlements.filter((id): id is string => typeof id === 'string').slice(-MAX_BOOKED) : [],
    coins: Math.max(0, Math.floor(num(r.coins, 0))),
  };
}

/** Repository of this browser. */
export function createLocalProfileRepository(storage: KeyValueStorage, clock: () => number = () => Date.now()): CompetitiveProfileRepository {
  const save = (profile: CompetitiveProfile) => storage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
  return {
    save,
    load() {
      const stored = readObject<CompetitiveProfile>(storage, PROFILE_STORAGE_KEY, () => true);
      const profile = normalizeProfile(stored, clock());
      if (!stored) save(profile); // keep the generated playerId stable
      return profile;
    },
  };
}

/* ------------------------------------------------------------------------------------------ */
/* Pure profile transitions                                                                    */
/* ------------------------------------------------------------------------------------------ */

export function claimDailyReload(profile: CompetitiveProfile, now: number): CompetitiveProfile {
  if (!canClaimDailyReload(profile.bankroll, profile.lastDailyReloadAt, now)) return profile;
  return { ...profile, bankroll: applyDailyReload(profile.bankroll), lastDailyReloadAt: now };
}

export function isCompetitiveLocked(profile: CompetitiveProfile, now: number): boolean {
  return profile.competitiveLockedUntil !== null && profile.competitiveLockedUntil > now;
}

/** When the last limit of this profile that runs on the clock ends: the lock, the reload wait, a buy-in floor. 0 when none runs. */
export function lastProfileDeadline(profile: CompetitiveProfile): number {
  const reloadAt = profile.bankroll < DAILY_RELOAD_THRESHOLD && profile.lastDailyReloadAt !== null ? profile.lastDailyReloadAt + DAILY_RELOAD_COOLDOWN_MS : 0;
  return Math.max(0, profile.competitiveLockedUntil ?? 0, reloadAt, ...Object.values(profile.ratholingLocks).map((lock) => lock.expiresAt));
}

/** The buy-in leaves the bankroll when the player sits down at a competitive table. */
export function startSession(profile: CompetitiveProfile, session: CompetitiveOpenSession): CompetitiveProfile {
  const buyIn = Math.min(profile.bankroll, Math.max(0, Math.floor(session.buyIn)));
  return { ...profile, bankroll: profile.bankroll - buyIn, openSession: { ...session, buyIn } };
}

/** Takes over what the account has, or nothing at all for a guest: RP exist only with an account. */
export function adoptStanding(
  profile: CompetitiveProfile, standing: Pick<ChallengeProgress, 'seasonId' | 'rp' | 'competitive' | 'leaves'> | null, now: number,
): CompetitiveProfile {
  const { sessions, hands, netBb } = standing?.competitive ?? { sessions: 0, hands: 0, netBb: 0 };
  const next: CompetitiveProfile = {
    ...profile,
    seasonId: standing?.seasonId ?? seasonAt(now).id,
    rp: standing?.rp ?? 0,
    sessionsPlayed: sessions,
    handsPlayed: hands,
    netBbTotal: netBb,
    earlyLeaveTimestamps: strikesInWindow(standing?.leaves ?? [], now),
  };
  return JSON.stringify(next) === JSON.stringify(profile) ? profile : next;
}

/** Whether this settlement closes the session that is open right now. A repeated one of an earlier session does not. */
export function settlesOpenSession(profile: Pick<CompetitiveProfile, 'openSession' | 'bookedSettlements'>, s: CompetitiveSessionSettlement): boolean {
  return profile.openSession?.roomCode === s.roomCode && !(s.id && profile.bookedSettlements.includes(s.id));
}

/** Applies the server's session settlement (bankroll, RP, strikes, lock, ratholing floor, stats), once. */
export function applySettlement(profile: CompetitiveProfile, s: CompetitiveSessionSettlement, now: number): CompetitiveProfile {
  if (!settlesOpenSession(profile, s)) return profile;
  const tier = getTier(s.tierId);
  const strikes = strikesInWindow(profile.earlyLeaveTimestamps, now);
  const nextLocks: RatholingLocks = { ...profile.ratholingLocks };
  if (!s.penaltyApplied) {
    const lock = createRatholingLock(tier, s.payoutChips, s.buyInTotal, now);
    if (lock) nextLocks[s.tierId] = lock;
  }
  const lockUntil = s.newLockDurationMs > 0 ? now + s.newLockDurationMs : profile.competitiveLockedUntil;
  return {
    ...profile,
    bankroll: profile.bankroll + Math.max(0, s.payoutChips),
    rp: s.account?.rpAfter ?? Math.max(0, profile.rp + s.rpDelta),
    sessionsPlayed: profile.sessionsPlayed + 1,
    handsPlayed: profile.handsPlayed + Math.max(0, s.activeHandsPlayed),
    netBbTotal: Math.round((profile.netBbTotal + s.netChips / tier.bigBlind) * 10) / 10,
    earlyLeaveTimestamps: s.penaltyApplied ? [...strikes, now] : strikes,
    competitiveLockedUntil: lockUntil !== null && lockUntil > now ? lockUntil : null,
    ratholingLocks: nextLocks,
    openSession: null,
    bookedSettlements: s.id ? [...profile.bookedSettlements, s.id].slice(-MAX_BOOKED) : profile.bookedSettlements,
  };
}

/**
 * The table knows nothing about this session any more (never sat down, or the server started anew): the buy-in is
 * booked back without RP, so the bankroll never silently loses chips.
 */
export function abandonOpenSession(profile: CompetitiveProfile): CompetitiveProfile {
  if (!profile.openSession) return profile;
  return { ...profile, bankroll: profile.bankroll + profile.openSession.buyIn, openSession: null };
}
