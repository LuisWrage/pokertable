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

/**
 * Structural check of untrusted JSON before any field is used (Codex review R4). Deterministic: a payload that
 * fails here can never succeed later, so the caller classifies it as review, never as a transient error.
 */
export function eventShapeErrors(x: unknown): string[] {
  const obj = (o: unknown): o is Record<string, unknown> => typeof o === 'object' && o !== null && !Array.isArray(o);
  const int = (n: unknown) => Number.isSafeInteger(n);
  const str = (s: unknown) => typeof s === 'string' && s.length > 0 && s.length <= 200;
  if (!obj(x)) return ['shape'];
  const errors: string[] = [];
  if (x.v !== EVENT_SCHEMA_VERSION) errors.push('schema version');
  for (const k of ['eventId', 'instanceId', 'handId', 'pool'] as const) if (!str(x[k])) errors.push(k);
  for (const k of ['seq', 'bigBlind', 'startedMs', 'settledMs'] as const) if (!int(x[k])) errors.push(k);
  if (x.rake !== undefined && !int(x.rake)) errors.push('rake');
  const list = (k: string, item: (o: Record<string, unknown>) => boolean) => {
    const a = x[k];
    if (!Array.isArray(a) || a.length > 64 || !a.every(o => obj(o) && item(o))) errors.push(k);
  };
  list('results', r => str(r.playerId) && str(r.visitId) && int(r.startChips) && int(r.committed) && int(r.returned)
    && int(r.endChips) && typeof r.showdown === 'boolean');
  list('awards', a => int(a.potNo) && str(a.playerId) && int(a.chips));
  list('exits', e => str(e.visitId) && str(e.playerId) && int(e.exitedMs) && int(e.endChips));
  return errors;
}

export function validateEvent(e: SettledHandEvent): string[] {
  const shape = eventShapeErrors(e);
  if (shape.length) return shape.map(s => `shape ${s}`);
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
