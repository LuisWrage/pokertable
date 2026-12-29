/**
 * Lobby side of the matchmaker for public Competitive tables (/api/match/*).
 *
 * A server without the MatchDirectory binding has no matchmaker (`off`): the lobby then opens an own fresh table.
 * A matchmaker that does not answer (`unreachable`) is something else: nobody is seated without having been asked.
 */
import { deviceStore, type KeyValueStorage } from '../utils/browserStorage';
import { askServer, type ServerAnswer } from '../utils/ownServer';
import type { TierId } from '../../shared/competitive/tiers';
import { randomCode } from '../../shared/utils/randomCode';

export type MatchPreference = 'existing' | 'fresh';

export interface MatchListing {
  freeSeats: number;
  existingWaitMs: number | null;
  freshWaitMs: number | null;
  occupancyPct: number;
  tables: { roomCode: string; freeSeats: number; players: number; humans: number; waitMs: number | null }[];
}

/** Why there is no answer of the matchmaker itself. */
type MatchTrouble = { status: 'off' } | { status: 'limited'; seconds: number } | { status: 'unreachable' };

export type MatchListResult = { status: 'open'; listing: MatchListing } | MatchTrouble;

export type MatchRequestResult =
  | { status: 'reserved'; reservationId: string; roomCode: string; seatIndex: number; expiresAt: number; waitMs: number; fresh: boolean }
  | { status: 'waiting'; roomCode: string; waitMs: number | null; reason: string }
  | MatchTrouble;

const PLAYER_KEY = 'kyoto_match_player';
const ID_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

/** A stable, anonymous id for this browser. Only used to make seat holds idempotent (double click, reload). */
export function matchPlayerId(storage: KeyValueStorage = deviceStore): string {
  const existing = storage.getItem(PLAYER_KEY);
  if (existing && /^[A-Za-z0-9_-]{8,64}$/.test(existing)) return existing;
  const id = `p_${randomCode(20, ID_LETTERS)}`;
  storage.setItem(PLAYER_KEY, id);
  return id;
}

/** Anything the matchmaker should not have said counts as no answer: ask again rather than sit somewhere. */
function trouble(answer: ServerAnswer): MatchTrouble {
  if (answer.kind === 'off') return { status: 'off' };
  if (answer.kind === 'limited') return { status: 'limited', seconds: answer.seconds };
  return { status: 'unreachable' };
}

const isListing = (x: unknown): x is MatchListing =>
  !!x && typeof x === 'object' && typeof (x as MatchListing).freeSeats === 'number' && Array.isArray((x as MatchListing).tables);

interface Asking {
  signal?: AbortSignal;
  f?: typeof fetch;
}

/** Free seats and honest waits for one tier of the practice pool. */
export async function fetchMatchListing(tierId: TierId, asking: Asking = {}): Promise<MatchListResult> {
  const answer = await askServer(`/api/match/list?pool=practice&tier=${encodeURIComponent(tierId)}`, asking);
  return answer.kind === 'ok' && isListing(answer.body) ? { status: 'open', listing: answer.body } : trouble(answer);
}

/** Ask for a seat. Idempotent per browser: asking twice gets the same hold back. */
export async function requestMatchSeat(input: { tierId: TierId; rating: number; preference: MatchPreference }, asking: Asking = {}): Promise<MatchRequestResult> {
  const body = { playerId: matchPlayerId(), pool: 'practice', tier: input.tierId, rating: input.rating, preference: input.preference };
  const answer = await askServer('/api/match/request', { method: 'POST', body, ...asking });
  if (answer.kind === 'ok') {
    const seat = answer.body as MatchRequestResult | null;
    if (seat?.status === 'reserved' || seat?.status === 'waiting') return seat;
  }
  return trouble(answer);
}

export async function cancelMatchSeat(): Promise<void> {
  await askServer('/api/match/cancel', { method: 'POST', body: { playerId: matchPlayerId() } });
}

/** "ca. 12 s" / "ca. 2 min". */
export function formatMatchWait(ms: number): string {
  const s = Math.max(1, Math.ceil(ms / 1000));
  if (s < 90) return `ca. ${s} s`;
  return `ca. ${Math.ceil(s / 60)} min`;
}

/** Every chair is taken, one is promised. An unknown wait stays unsaid. */
export const seatAfterHandLine = (waitMs: number | null): string =>
  `Alles voll. Nach der Hand wird ein Platz frei${waitMs ? `, ${formatMatchWait(waitMs)}` : ''}.`;

const firstOpponent = (waitMs: number | null) => (waitMs ? ` Der erste Gegner kommt nach ${formatMatchWait(waitMs)}.` : '');

/** One line under the choice: what the chosen option will honestly do. */
export function matchStatusLine({ tables, freeSeats, existingWaitMs, freshWaitMs }: MatchListing, preference: MatchPreference): string {
  if (preference === 'fresh') return `Neuer Tisch.${firstOpponent(freshWaitMs)}`;
  if (freeSeats > 0) {
    const free = freeSeats === 1 ? '1 Platz ist frei' : `${freeSeats} Plätze sind frei`;
    if (existingWaitMs === null) return `${free}.`;
    return existingWaitMs > 0 ? `${free}, ${formatMatchWait(existingWaitMs)}.` : `${free}. Du sitzt sofort.`;
  }
  // A spare table without players is one nobody sits at yet.
  if (tables.every((t) => t.players === 0)) return `Noch niemand da.${firstOpponent(freshWaitMs)}`;
  return tables.some((t) => t.players > t.humans) ? seatAfterHandLine(existingWaitMs) : 'Alles voll. Du bekommst einen neuen Tisch.';
}
