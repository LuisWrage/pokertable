/**
 * Competitive profile (bankroll, RP, strikes, locks) behind an exchangeable repository interface.
 * Phase-1 test version: stored in localStorage under `kyoto_competitive_profile_v1`. A later account / D1 backend
 * only has to implement `CompetitiveProfileRepository`; the UI talks to the interface alone.
 */
import {
  applyDailyReload,
  canClaimDailyReload,
  createRatholingLock,
  strikesInWindow,
  type RatholingLocks,
} from './competitiveEngine';
import { getTier, isTierId, type TierId } from './tiers';
import type { CompetitiveSessionSettlement } from '../types/protocol';

export const PROFILE_STORAGE_KEY = 'kyoto_competitive_profile_v1';
export const START_BANKROLL = 5_000;
export const CURRENT_SEASON_ID = 'S1';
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
  /** Cosmetic-shop currency (Phase-1: shown only, earned later through season milestones). */
  coins: number;
}

export interface CompetitiveProfileRepository {
  load(): CompetitiveProfile;
  save(profile: CompetitiveProfile): void;
}

/** Minimal Storage shape (window.localStorage, or an in-memory map in tests). */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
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
    seasonId: CURRENT_SEASON_ID,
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
    seasonId: typeof r.seasonId === 'string' ? r.seasonId : CURRENT_SEASON_ID,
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

/** localStorage-backed repository (Phase-1 test version, no account). */
export function createLocalProfileRepository(storage: KeyValueStorage | null, clock: () => number = () => Date.now()): CompetitiveProfileRepository {
  let memory: CompetitiveProfile | null = null;
  return {
    load() {
      let raw: unknown = memory;
      if (storage) {
        try {
          const s = storage.getItem(PROFILE_STORAGE_KEY);
          raw = s ? JSON.parse(s) : null;
        } catch {
          raw = memory;
        }
      }
      const profile = normalizeProfile(raw, clock());
      if (!raw) this.save(profile); // keep the generated playerId stable
      return profile;
    },
    save(profile) {
      memory = profile;
      if (!storage) return;
      try {
        storage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
      } catch {
        /* storage full / unavailable: memory copy stays */
      }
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

/** The buy-in leaves the bankroll when the player sits down at a competitive table. */
export function startSession(profile: CompetitiveProfile, session: CompetitiveOpenSession): CompetitiveProfile {
  const buyIn = Math.min(profile.bankroll, Math.max(0, Math.floor(session.buyIn)));
  return { ...profile, bankroll: profile.bankroll - buyIn, openSession: { ...session, buyIn } };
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
    rp: Math.max(0, profile.rp + s.rpDelta),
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
