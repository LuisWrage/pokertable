/**
 * Client-side glue of a competitive session: room code, the pending join intent (lobby -> table) and the settlement
 * hand-off (table -> lobby summary). sessionStorage only: nothing here leaves the browser tab.
 */
import type { CompetitiveJoinInfo, CompetitiveSessionSettlement } from '../types/protocol';
import { readObject, tabStore } from '../utils/browserStorage';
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
/** Why the table did not take the player; the lobby shows it once they are back there. */
const REFUSAL_KEY = 'kyoto_comp_refusal';
export const saveRefusal = (message: string) => tabStore.setItem(REFUSAL_KEY, message);
export const readRefusal = () => tabStore.getItem(REFUSAL_KEY);
export const clearRefusal = () => tabStore.removeItem(REFUSAL_KEY);

const SUMMARY_KEY = 'kyoto_comp_summary';

export interface CompetitiveJoinIntent extends CompetitiveJoinInfo {
  tierId: TierId;
  name: string;
  /** Public tables: the matchmaker's seat hold for this room. */
  matchReservationId?: string;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export const saveJoinIntent = (room: string, intent: CompetitiveJoinIntent) => tabStore.setItem(JOIN_KEY(room), JSON.stringify(intent));
export const readJoinIntent = (room: string) =>
  readObject<CompetitiveJoinIntent>(
    tabStore,
    JOIN_KEY(room),
    (i) => isTierId(i.tierId) && typeof i.name === 'string' && isNum(i.buyIn) && isNum(i.strikesInLast24h) && isNum(i.currentRp),
  );
export const clearJoinIntent = (room: string) => tabStore.removeItem(JOIN_KEY(room));

export interface CompetitiveSummary {
  settlement: CompetitiveSessionSettlement;
  rpBefore: number;
  rpAfter: number;
  bankrollAfter: number;
  lockedUntil: number | null;
}

export const saveSummary = (s: CompetitiveSummary) => tabStore.setItem(SUMMARY_KEY, JSON.stringify(s));
export const readSummary = () =>
  readObject<CompetitiveSummary>(
    tabStore,
    SUMMARY_KEY,
    (s) => isNum(s.rpBefore) && isNum(s.rpAfter) && isNum(s.bankrollAfter) && isTierId(s.settlement?.tierId) && isNum(s.settlement.netChips),
  );
export const clearSummary = () => tabStore.removeItem(SUMMARY_KEY);
