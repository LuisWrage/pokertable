import type { RoomConfig } from '../shared/types/protocol';
import { COMPETITIVE_MAX_SEATS, COMPETITIVE_SHOT_CLOCK_SEC, getTier, isTierId, type TierId } from '../shared/competitive/tiers';
import { isLevelMinutes, LEVELS, TOURNAMENT_STACK } from '../shared/tournament/rules';
import { DEFAULT_TABLE_SKIN, tableSkinOrDefault } from '../shared/cosmetics/loadout';

/**
 * Room setup supplied by the creating host — either as WebSocket query params on the
 * creator's first connect (`?sb=10&bb=20&stack=2000&timer=25&seats=9&pw=...`) or as a
 * JSON body on `POST /parties/main/<room>`.
 */
export interface RoomSetupInput {
  smallBlind?: number;
  bigBlind?: number;
  startingStack?: number;
  turnTimerSec?: number;
  maxSeats?: number;
  password?: string;
  /** "Leere Plätze mit Bots füllen" (query `bots=1`, JSON `fillEmptySeatsWithBots: true`). */
  fillEmptySeatsWithBots?: boolean;
  /** Public table (query `vis=public`): listed for everyone, fills up on its own, invited guests have priority. */
  visibility?: 'private' | 'public';
  /** Public table (query `three=1`): the dealer chooses two or three hole cards before every hand. */
  threeCardRule?: boolean;
  fastPace?: boolean;
  runTwice?: boolean;
  /** Private table (query `turnier=3`): a tournament whose blinds rise every so many minutes. */
  tournamentMin?: number;
  /** Query `skin`: table skin of its creator, as the browser named it. Checked in `buildRoomConfig`. */
  tableSkinId?: unknown;
  /** Public table: key inside the invite link (query `inv`). Whoever brings it counts as invited. Never broadcast. */
  inviteKey?: string;
  /** Secret of the browser that made the table (query `creator`). Whoever brings it is the host. Never broadcast. */
  creatorKey?: string;
}

/** What a table made by a player keeps when the server restarts (deploy, eviction): its rules, never its players. */
export interface SavedSetup {
  config: RoomConfig;
  passwordHash: string | null;
  inviteKey: string | null;
  creatorKey: string | null;
}

export interface SetupStore {
  load(): SavedSetup | null;
  save(setup: SavedSetup): void;
}

const DEFAULT_ROOM_SETUP = {
  smallBlind: 10,
  bigBlind: 20,
  startingStack: 2000,
  turnTimerSec: 25,
  maxSeats: 9,
} as const;

const LIMITS = {
  minSeats: 2,
  maxSeats: 9,
  minTimerSec: 5,
  maxTimerSec: 120,
  maxBlind: 1_000_000,
  maxStack: 1_000_000_000,
  maxPasswordLength: 64,
} as const;

function toInt(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return undefined;
  return Math.floor(n);
}

function toBool(value: unknown): boolean | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === '1' || value === 'true' || value === 'on') return true;
  if (value === 0 || value === '0' || value === 'false' || value === 'off') return false;
  return undefined;
}

function toVisibility(value: unknown): 'private' | 'public' | undefined {
  return value === 'public' || value === 'private' ? value : undefined;
}

/** The key part of `CLUB-XXXXX-KKKKKK`. */
export function normalizeInviteKey(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const key = value.trim().toUpperCase();
  return /^[A-Z0-9]{6}$/.test(key) ? key : undefined;
}

function normalizeCreatorKey(value: unknown): string | undefined {
  return typeof value === 'string' && /^[A-Z0-9]{16}$/.test(value) ? value : undefined;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/** Reads setup params from a connection query. Returns null if the query carries no setup at all. */
export function parseSetupFromQuery(params: Record<string, string | undefined>): RoomSetupInput | null {
  const pick = (...keys: string[]) => {
    for (const k of keys) if (params[k] !== undefined) return params[k];
    return undefined;
  };
  const sb = pick('sb', 'smallBlind');
  const bb = pick('bb', 'bigBlind');
  const stack = pick('stack', 'startingStack');
  const timer = pick('timer', 'turnTimerSec');
  const seats = pick('seats', 'maxSeats');
  const pw = pick('pw', 'password');
  const bots = pick('bots', 'fillEmptySeatsWithBots');
  if ([sb, bb, stack, timer, seats].every((v) => v === undefined)) return null;
  return {
    smallBlind: toInt(sb),
    bigBlind: toInt(bb),
    startingStack: toInt(stack),
    turnTimerSec: toInt(timer),
    maxSeats: toInt(seats),
    password: typeof pw === 'string' ? pw : undefined,
    fillEmptySeatsWithBots: toBool(bots),
    visibility: toVisibility(pick('vis', 'visibility')),
    threeCardRule: toBool(pick('three', 'threeCardRule')),
    fastPace: toBool(pick('fast', 'fastPace')),
    runTwice: toBool(pick('twice', 'runTwice')),
    tournamentMin: toInt(pick('turnier', 'tournamentMin')),
    tableSkinId: pick('skin', 'tableSkinId'),
    inviteKey: normalizeInviteKey(pick('inv', 'inviteKey')),
    creatorKey: normalizeCreatorKey(params.creator),
  };
}

/** Reads setup from an untrusted JSON body (HTTP POST). */
export function parseSetupFromJson(body: unknown): RoomSetupInput | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  return {
    smallBlind: toInt(b.smallBlind ?? b.sb),
    bigBlind: toInt(b.bigBlind ?? b.bb),
    startingStack: toInt(b.startingStack ?? b.stack),
    turnTimerSec: toInt(b.turnTimerSec ?? b.timer),
    maxSeats: toInt(b.maxSeats ?? b.seats),
    password: typeof (b.password ?? b.pw) === 'string' ? String(b.password ?? b.pw) : undefined,
    fillEmptySeatsWithBots: toBool(b.fillEmptySeatsWithBots ?? b.bots),
    visibility: toVisibility(b.visibility ?? b.vis),
    threeCardRule: toBool(b.threeCardRule ?? b.three),
    fastPace: toBool(b.fastPace ?? b.fast),
    runTwice: toBool(b.runTwice),
    tournamentMin: toInt(b.tournamentMin ?? b.turnier),
    tableSkinId: b.tableSkinId ?? b.skin,
    inviteKey: normalizeInviteKey(b.inviteKey ?? b.inv),
    creatorKey: normalizeCreatorKey(b.creator),
  };
}

/**
 * Builds a sane, clamped casual RoomConfig. `passwordHash` is deliberately NEVER put into the
 * config because the config is broadcast to every client inside PublicTableState.
 */
export function buildRoomConfig(roomCode: string, input: RoomSetupInput | null): RoomConfig {
  const levelMin = input?.visibility !== 'public' && isLevelMinutes(input?.tournamentMin) ? input.tournamentMin : null;
  const smallBlind = levelMin ? LEVELS[0][0] : clamp(input?.smallBlind ?? DEFAULT_ROOM_SETUP.smallBlind, 1, LIMITS.maxBlind);
  let bigBlind = levelMin ? LEVELS[0][1] : input?.bigBlind ?? smallBlind * 2;
  if (bigBlind < smallBlind) bigBlind = smallBlind * 2;
  bigBlind = clamp(bigBlind, smallBlind, LIMITS.maxBlind * 2);
  const startingStack = levelMin ? TOURNAMENT_STACK : clamp(input?.startingStack ?? DEFAULT_ROOM_SETUP.startingStack, bigBlind, LIMITS.maxStack);
  const tableSkinId = tableSkinOrDefault(input?.tableSkinId);
  return {
    roomCode,
    mode: 'casual',
    maxSeats: clamp(input?.maxSeats ?? DEFAULT_ROOM_SETUP.maxSeats, LIMITS.minSeats, LIMITS.maxSeats),
    smallBlind,
    bigBlind,
    startingStack,
    turnTimerSec: clamp(input?.turnTimerSec ?? DEFAULT_ROOM_SETUP.turnTimerSec, LIMITS.minTimerSec, LIMITS.maxTimerSec),
    allowRabbitHunt: false,
    fillEmptySeatsWithBots: input?.fillEmptySeatsWithBots === true && input.visibility !== 'public',
    ...(input?.visibility === 'public' ? { visibility: 'public' as const } : {}),
    ...(input?.visibility === 'public' && input.threeCardRule === true ? { threeCardRule: true } : {}),
    ...(input?.visibility !== 'public' && input?.fastPace === true ? { fastPace: true } : {}),
    ...(input?.visibility !== 'public' && input?.runTwice === true ? { runTwice: true } : {}),
    ...(levelMin ? { tournament: { levelMin } } : {}),
    ...(tableSkinId === DEFAULT_TABLE_SKIN ? {} : { tableSkinId }),
  };
}

export function normalizePassword(pw: string | undefined): string | null {
  if (typeof pw !== 'string') return null;
  const trimmed = pw.trim().slice(0, LIMITS.maxPasswordLength);
  return trimmed.length > 0 ? trimmed : null;
}

/** SHA-256(roomCode:password) as hex. Kept server-side only. */
export async function hashPassword(roomCode: string, password: string): Promise<string> {
  const data = new TextEncoder().encode(`${roomCode}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Length-independent constant-time-ish string comparison for secrets. */
export function safeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

export function randomHex(bytes: number): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

/* ------------------------------------------------------------------------------------------ */
/* Competitive rooms                                                                           */
/* ------------------------------------------------------------------------------------------ */

const COMPETITIVE_CODE_RE = /^COMP-([A-Z]+)-[A-Z0-9]{3,12}$/;

/**
 * Competitive room-id convention `COMP-<TIER>-<SESSION>` (e.g. COMP-AIZOME-7K2PQ). The tier comes from the code
 * itself, so a competitive table can never be configured with other blinds by query params or HTTP setup.
 */
export function parseCompetitiveRoomCode(roomCode: string): TierId | null {
  const m = COMPETITIVE_CODE_RE.exec(roomCode.toUpperCase());
  if (!m || !m[1]) return null;
  const id = m[1].toLowerCase();
  return isTierId(id) ? id : null;
}

/**
 * Matchmaker table codes `COMP-<TIER>-M<P|R><6>` carry their pool. The room derives it from the code at
 * construction, before the first join, so a pool never depends on a later matchmaker RPC.
 */
export function bracketOfCode(code: string): { tierId: TierId; pool: 'practice' | 'ranked' } | null {
  const m = /^COMP-([A-Z]+)-M([PR])[A-Z0-9]{6}$/.exec(code.toUpperCase());
  if (!m || !m[1]) return null;
  const tierId = m[1].toLowerCase();
  if (!isTierId(tierId)) return null;
  return { tierId, pool: m[2] === 'R' ? 'ranked' : 'practice' };
}

/** Fixed 6-max competitive config: blinds strictly from the tier, 20 s shot clock, no rabbit hunt, no host bots. */
export function buildCompetitiveRoomConfig(roomCode: string, tierId: TierId): RoomConfig {
  const tier = getTier(tierId);
  return {
    roomCode,
    mode: 'competitive',
    competitiveTierId: tierId,
    maxSeats: COMPETITIVE_MAX_SEATS,
    smallBlind: tier.smallBlind,
    bigBlind: tier.bigBlind,
    startingStack: tier.minBuyIn,
    turnTimerSec: COMPETITIVE_SHOT_CLOCK_SEC,
    allowRabbitHunt: false,
    fillEmptySeatsWithBots: false,
  };
}
