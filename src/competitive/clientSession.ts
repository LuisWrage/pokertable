/**
 * Client-side glue of a competitive session: room code, the pending join intent (lobby -> table) and the settlement
 * hand-off (table -> lobby summary). sessionStorage only: nothing here leaves the browser tab.
 */
import type { CompetitiveJoinInfo, CompetitiveSessionSettlement } from '../types/protocol';
import { isTierId, type TierId } from './tiers';

const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/** `COMP-<TIER>-<5 chars>`: the server derives the tier rules from this code. */
export function generateCompetitiveRoomCode(tierId: TierId): string {
  const bytes = new Uint8Array(5);
  crypto.getRandomValues(bytes);
  let out = `COMP-${tierId.toUpperCase()}-`;
  for (const b of bytes) out += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return out;
}

const JOIN_KEY = (room: string) => `kyoto_comp_join:${room}`;
const SUMMARY_KEY = 'kyoto_comp_summary';

export interface CompetitiveJoinIntent extends CompetitiveJoinInfo {
  tierId: TierId;
  name: string;
  /** Public tables: the matchmaker's seat hold for this room. */
  matchReservationId?: string;
}

/** What an older build or another hand wrote is dropped, not trusted. */
function read<T>(key: string, isValid: (v: Partial<T>) => boolean): T | null {
  try {
    const parsed: unknown = JSON.parse(window.sessionStorage.getItem(key) ?? 'null');
    return parsed && typeof parsed === 'object' && isValid(parsed) ? (parsed as T) : null;
  } catch {
    return null;
  }
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function write(key: string, value: unknown): void {
  try {
    if (value === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable */
  }
}

export const saveJoinIntent = (room: string, intent: CompetitiveJoinIntent) => write(JOIN_KEY(room), intent);
export const readJoinIntent = (room: string) =>
  read<CompetitiveJoinIntent>(
    JOIN_KEY(room),
    (i) => isTierId(i.tierId) && typeof i.name === 'string' && isNum(i.buyIn) && isNum(i.strikesInLast24h) && isNum(i.currentRp),
  );
export const clearJoinIntent = (room: string) => write(JOIN_KEY(room), null);

export interface CompetitiveSummary {
  settlement: CompetitiveSessionSettlement;
  rpBefore: number;
  rpAfter: number;
  bankrollAfter: number;
  lockedUntil: number | null;
}

export const saveSummary = (s: CompetitiveSummary) => write(SUMMARY_KEY, s);
export const readSummary = () =>
  read<CompetitiveSummary>(
    SUMMARY_KEY,
    (s) => isNum(s.rpBefore) && isNum(s.rpAfter) && isNum(s.bankrollAfter) && isTierId(s.settlement?.tierId) && isNum(s.settlement.netChips),
  );
export const clearSummary = () => write(SUMMARY_KEY, null);
