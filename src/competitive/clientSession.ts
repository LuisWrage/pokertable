/**
 * Client-side glue of a competitive session: room code, the pending join intent (lobby -> table) and the settlement
 * hand-off (table -> lobby summary). sessionStorage only: nothing here leaves the browser tab.
 */
import type { CompetitiveJoinInfo, CompetitiveSessionSettlement } from '../types/protocol';
import type { TierId } from './tiers';

const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/** `COMP-<TIER>-<5 chars>`: the server derives the tier rules from this code. */
export function generateCompetitiveRoomCode(tierId: TierId): string {
  const bytes = new Uint8Array(5);
  crypto.getRandomValues(bytes);
  let out = `COMP-${tierId.toUpperCase()}-`;
  for (const b of bytes) out += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return out;
}

export function isCompetitiveRoomCode(code: string): boolean {
  return /^COMP-[A-Z]+-[A-Z0-9]+$/i.test(code);
}

const JOIN_KEY = (room: string) => `kyoto_comp_join:${room}`;
const SUMMARY_KEY = 'kyoto_comp_summary';

export interface CompetitiveJoinIntent extends CompetitiveJoinInfo {
  tierId: TierId;
  name: string;
  /** Public tables: the matchmaker's seat hold for this room. */
  matchReservationId?: string;
}

function read<T>(key: string): T | null {
  try {
    const raw = window.sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable */
  }
}

export const saveJoinIntent = (room: string, intent: CompetitiveJoinIntent) => write(JOIN_KEY(room), intent);
export const readJoinIntent = (room: string) => read<CompetitiveJoinIntent>(JOIN_KEY(room));
export const clearJoinIntent = (room: string) => write(JOIN_KEY(room), null);

export interface CompetitiveSummary {
  settlement: CompetitiveSessionSettlement;
  rpBefore: number;
  rpAfter: number;
  bankrollAfter: number;
  lockedUntil: number | null;
}

export const saveSummary = (s: CompetitiveSummary) => write(SUMMARY_KEY, s);
export const readSummary = () => read<CompetitiveSummary>(SUMMARY_KEY);
export const clearSummary = () => write(SUMMARY_KEY, null);
