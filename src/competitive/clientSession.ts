/**
 * Client-side glue of a competitive session: room code, the pending join intent (lobby -> table) and the settlement
 * hand-off (table -> lobby summary). sessionStorage only: nothing here leaves the browser tab.
 */
import type { CompetitiveJoinInfo, CompetitiveSessionSettlement } from '../../shared/types/protocol';
import { readObject, tabStore } from '../utils/browserStorage';
import { randomCode } from '../../shared/utils/randomCode';
import { isTierId, type TierId } from '../../shared/competitive/tiers';

/** `COMP-<TIER>-<5 chars>`: the server derives the tier rules from this code. */
export function generateCompetitiveRoomCode(tierId: TierId): string {
  return `COMP-${tierId.toUpperCase()}-${randomCode(5)}`;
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
  /** Part of the change that came from challenges and not from the table. */
  challengeRp?: number;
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
