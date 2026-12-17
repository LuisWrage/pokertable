/**
 * The settled-hand event that travels from a room (SQLite Durable Object) to the shared database (D1).
 * One event per finished hand. Its canonical JSON is stored in settlement_outbox.payload and hashed into the
 * digest that both sides compare.
 */
import { validateHand } from '../rating/stats';
import { canonicalJson, sha256Hex } from './digest';

export type Pool = 'private' | 'ranked' | 'practice' | 'simulation';
export const EVENT_SCHEMA_VERSION = 1;

export interface SettledResult {
  playerId: string;
  visitId: string;
  startChips: number;
  committed: number;
  returned: number;
  endChips: number;
  showdown: boolean;
}

/** Individual pot shares, captured BEFORE they are merged for display (V3 handover requirement). */
export interface SettledAward { potNo: number; playerId: string; chips: number }

/** Visit closed by this hand (bust-out or leave after the hand). Projected onto `visits`. */
export interface SettledExit { visitId: string; playerId: string; exitedMs: number; endChips: number }

export interface SettledHandEvent {
  v: typeof EVENT_SCHEMA_VERSION;
  eventId: string;
  instanceId: string;
  handId: string;
  pool: Pool;
  seq: number;
  bigBlind: number;
  /** Absent in original v1 payloads, equivalent to zero. */
  rake?: number;
  startedMs: number;
  settledMs: number;
  results: SettledResult[];
  awards: SettledAward[];
  exits: SettledExit[];
}

export const eventIdFor = (instanceId: string, handId: string) => `${instanceId}:${handId}`;

export function validateEvent(e: SettledHandEvent): string[] {
  const errors: string[] = [];
  if (e.v !== EVENT_SCHEMA_VERSION) errors.push('schema version');
  if (e.eventId !== eventIdFor(e.instanceId, e.handId)) errors.push('event id');
  if (!(Number.isSafeInteger(e.seq) && e.seq > 0)) errors.push('seq');
  if (!(e.settledMs >= e.startedMs)) errors.push('time order');
  if (!['private', 'ranked', 'practice', 'simulation'].includes(e.pool)) errors.push('pool');
  if (e.results.length < 1) errors.push('no participants');
  errors.push(...validateHand({
    eventId: e.eventId, startedMs: e.startedMs, bigBlind: e.bigBlind, awards: e.awards, rake: e.rake,
    players: e.results.map(r => ({ ...r })),
  }));
  const results = new Map(e.results.map(r => [r.playerId, r]));
  for (const x of e.exits) {
    const r = results.get(x.playerId);
    if (!r || r.visitId !== x.visitId) errors.push(`exit ${x.visitId}`);
    else if (r.endChips !== x.endChips) errors.push(`exit chips ${x.visitId}`);
    if (x.exitedMs < e.settledMs) errors.push(`exit time ${x.visitId}`);
  }
  return errors;
}

export function encodeEvent(e: SettledHandEvent): { payload: string; digest: string } {
  const payload = canonicalJson(e);
  return { payload, digest: sha256Hex(payload) };
}
