/**
 * Lobby side of the public-table matchmaker (2B). Talks to /api/match/* on the same origin.
 *
 * The directory only exists once the MatchDirectory binding is deployed. Until then every call answers `null`
 * ("off") and the lobby keeps its old flow (own fresh room code, opponents from the room's local arrivals).
 */
import type { TierId } from './tiers';

export type MatchPreference = 'existing' | 'fresh';

export interface MatchListing {
  freeSeats: number;
  existingWaitMs: number | null;
  freshWaitMs: number | null;
  occupancyPct: number;
  tables: { roomCode: string; freeSeats: number; players: number; waitMs: number | null }[];
}

export type MatchRequestResult =
  | { status: 'reserved'; reservationId: string; roomCode: string; seatIndex: number; expiresAt: number; waitMs: number; fresh: boolean }
  | { status: 'waiting'; roomCode: string; waitMs: number | null; reason: string }
  | { status: 'limited'; seconds: number }
  | { status: 'rejected'; reason: string };

const PLAYER_KEY = 'kyoto_match_player';
const ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

/** A stable, anonymous id for this browser. Only used to make seat holds idempotent (double click, reload). */
export function matchPlayerId(storage: Pick<Storage, 'getItem' | 'setItem'> | null = safeStorage()): string {
  const existing = storage?.getItem(PLAYER_KEY);
  if (existing && /^[A-Za-z0-9_-]{8,64}$/.test(existing)) return existing;
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  let id = 'p_';
  for (const b of bytes) id += ID_ALPHABET[b % ID_ALPHABET.length];
  try {
    storage?.setItem(PLAYER_KEY, id);
  } catch {
    /* private mode: the id lives for this page only */
  }
  return id;
}

function safeStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

type Fetch = typeof fetch;

async function call<T>(f: Fetch, path: string, init?: RequestInit, limited?: (seconds: number) => void): Promise<T | null> {
  try {
    const res = await f(path, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } });
    if (res.status === 429) limited?.(Math.max(1, Math.min(60, Math.ceil(Number(res.headers.get('Retry-After')) || 60))));
    if (!res.ok) return null;
    if (!(res.headers.get('Content-Type') ?? '').includes('application/json')) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

const isListing = (x: unknown): x is MatchListing =>
  !!x && typeof x === 'object' && typeof (x as MatchListing).freeSeats === 'number' && Array.isArray((x as MatchListing).tables);

/** Free seats and honest waits for one tier of the practice pool. `null` = matchmaking off or unreachable. */
export async function fetchMatchListing(tierId: TierId, f: Fetch = fetch, limited?: (seconds: number) => void): Promise<MatchListing | null> {
  const body = await call<unknown>(f, `/api/match/list?pool=practice&tier=${encodeURIComponent(tierId)}`, undefined, limited);
  return isListing(body) ? body : null;
}

/** Ask for a seat. Idempotent per browser: a double click gets the same hold back. `null` = off. */
export async function requestMatchSeat(
  input: { tierId: TierId; rating: number; preference: MatchPreference },
  f: Fetch = fetch,
): Promise<MatchRequestResult | null> {
  let wait = 0;
  const body = await call<MatchRequestResult>(f, '/api/match/request', {
    method: 'POST',
    body: JSON.stringify({ playerId: matchPlayerId(), pool: 'practice', tier: input.tierId, rating: input.rating, preference: input.preference }),
  }, seconds => { wait = seconds; });
  if (wait) return { status: 'limited', seconds: wait };
  return body && typeof body === 'object' && 'status' in body ? body : null;
}

export async function cancelMatchSeat(f: Fetch = fetch): Promise<void> {
  await call(f, '/api/match/cancel', { method: 'POST', body: JSON.stringify({ playerId: matchPlayerId() }) });
}

/** "sofort" / "ca. 12 s" / "ca. 2 min" / "offen". Never rounds a real wait down to "sofort". */
export function formatMatchWait(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return 'offen';
  if (ms <= 0) return 'sofort';
  const s = Math.max(1, Math.ceil(ms / 1000));
  if (s < 90) return `ca. ${s} s`;
  return `ca. ${Math.ceil(s / 60)} min`;
}

/** One line under the choice: what the chosen option will honestly do. */
export function matchStatusLine(listing: MatchListing, preference: MatchPreference): string {
  if (preference === 'fresh') {
    return listing.freshWaitMs === null ? 'Neuer Tisch · Wartezeit offen' : `Neuer Tisch · erster Gegner ${formatMatchWait(listing.freshWaitMs)}`;
  }
  if (listing.freeSeats > 0) {
    const n = listing.freeSeats;
    return `${n} ${n === 1 ? 'freier Platz' : 'freie Plätze'} · ${formatMatchWait(listing.existingWaitMs)}`;
  }
  if (listing.tables.length === 0) return `Noch kein Tisch offen · neuer Tisch ${formatMatchWait(listing.freshWaitMs)}`;
  return `Alle Tische voll · Platz nach der Hand ${formatMatchWait(listing.existingWaitMs)}`;
}
