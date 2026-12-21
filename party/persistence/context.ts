/**
 * Registration context of a settled hand (Schritt 2F). The global ledger stores a hand only when its table
 * instance, players and visits exist (foreign keys). The room knows them; the event does not carry them, and
 * changing the event would change every digest. So the room freezes this context next to the event in its
 * outbox row (settlement_outbox.context) and the transport sends both.
 *
 * Only a real SQL NULL (rows settled before 2F) is a legacy row. legacyContext() then derives a conservative
 * context from the event plus the visits the ledger already knows. Any stored, non-NULL context must pass
 * checkContext() strictly (version, shape, exactly the participants of the event, unique seats); otherwise
 * the delivery goes to review instead of inventing identities (Codex review R6).
 */
import type { SettledHandEvent } from './event';

export const CONTEXT_VERSION = 1;

export interface ContextPlayer { id: string; kind: 'human' | 'ai'; name: string }
export interface ContextVisit { id: string; playerId: string; seat: number; joinedMs: number; startChips: number }

export interface LedgerContext {
  v: typeof CONTEXT_VERSION;
  instance: { roomCode: string; tier: string | null; capacity: number; openedMs: number };
  players: ContextPlayer[];
  visits: ContextVisit[];
}

const MAX_NAME = 40;
const clean = (s: string) => s.replace(/[\u0000-\u001f]/g, '').trim().slice(0, MAX_NAME) || '?';
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isInt = (x: unknown): x is number => Number.isSafeInteger(x);
const isStr = (x: unknown, max = 200): x is string => typeof x === 'string' && x.length > 0 && x.length <= max;

export type ContextCheck = { ok: true; context: LedgerContext } | { ok: false; reason: string };

/** Strict check of a stored context against its event. Never throws. */
export function checkContext(raw: string, e: SettledHandEvent): ContextCheck {
  let c: unknown;
  try { c = JSON.parse(raw); } catch { return { ok: false, reason: 'context is not JSON' }; }
  if (!isObj(c)) return { ok: false, reason: 'context shape' };
  if (c.v !== CONTEXT_VERSION) return { ok: false, reason: 'context version' };
  const i = c.instance;
  if (!isObj(i) || !isStr(i.roomCode, 64) || !(i.tier === null || isStr(i.tier, 32)) || !isInt(i.capacity)
    || i.capacity < 2 || i.capacity > 9 || !isInt(i.openedMs)) return { ok: false, reason: 'context instance' };
  // I1 (Codex re-review): the room writes roomCode = instanceId (party/pokerTable.ts settlement()). Anything else
  // is local corruption and must not register a foreign room code (live_room index) under this instance.
  if (i.roomCode !== e.instanceId) return { ok: false, reason: 'context instance' };
  if (!Array.isArray(c.players) || !Array.isArray(c.visits)) return { ok: false, reason: 'context shape' };
  if (c.players.length !== e.results.length || c.visits.length !== e.results.length) {
    return { ok: false, reason: 'context participants' };
  }
  const players = new Map<string, ContextPlayer>();
  for (const p of c.players) {
    if (!isObj(p) || !isStr(p.id) || (p.kind !== 'human' && p.kind !== 'ai') || typeof p.name !== 'string'
      || players.has(p.id)) return { ok: false, reason: 'context player' };
    players.set(p.id, { id: p.id, kind: p.kind, name: clean(p.name) });
  }
  const visits = new Map<string, ContextVisit>();
  const seats = new Set<number>();
  for (const v of c.visits) {
    if (!isObj(v) || !isStr(v.id) || !isStr(v.playerId) || !isInt(v.seat) || v.seat < 0 || v.seat >= i.capacity
      || !isInt(v.joinedMs) || !isInt(v.startChips) || v.startChips < 0 || visits.has(v.id) || seats.has(v.seat)) {
      return { ok: false, reason: 'context visit' };
    }
    seats.add(v.seat);
    visits.set(v.id, { id: v.id, playerId: v.playerId, seat: v.seat, joinedMs: Math.min(v.joinedMs, e.startedMs), startChips: v.startChips });
  }
  const out: LedgerContext = {
    v: CONTEXT_VERSION,
    instance: { roomCode: i.roomCode, tier: i.tier as string | null, capacity: i.capacity, openedMs: i.openedMs },
    players: [], visits: [],
  };
  for (const r of e.results) {
    const p = players.get(r.playerId);
    const v = visits.get(r.visitId);
    if (!p || !v || v.playerId !== r.playerId) return { ok: false, reason: 'context participants' };
    // I1: the room freezes the hand's start stack as the visit start; a context-only change is refused.
    if (v.startChips !== r.startChips) return { ok: false, reason: 'context visit' };
    out.players.push(p);
    out.visits.push(v);
  }
  return { ok: true, context: out };
}

/** A visit the ledger already knows for this instance (read just before the batch). */
export interface KnownVisit {
  id: string; playerId: string; seat: number; open: boolean;
  /** Seat guessed from a legacy row (legacy_visits). Missing = false. */
  guessed?: boolean;
  /** Closed only provisionally by an earlier legacy row (legacy_exits): may be reopened. Missing = false. */
  provisional?: boolean;
}

export const LEGACY_CAPACITY = 6;

export interface LegacyPlan {
  context: LedgerContext;
  /** Open guessed visits that sit this hand out: closed PROVISIONALLY (legacy_exits), before the guard. */
  closes: string[];
  /** Provisionally closed participants that come back: reopened on `seat`, before the guard. */
  reopens: Array<{ id: string; seat: number }>;
}

/**
 * Context for a row settled before 2F (SQL NULL). Seats and exits are unknown; presence in a hand is the only
 * evidence (Codex re-review L1/L3, and R3 of the first review). So every inferred exit is reversible:
 *   - an open GUESSED visit that does not take part in this hand is closed provisionally (legacy_exits). If the
 *     same visit takes part in a later hand (legacy or real), it is reopened and the inferred exit disappears;
 *     only the room's own exit records (event.exits) are final. Visits with a real seat are never closed here;
 *   - a known visit keeps its seat; a reopened one keeps it too unless an open visit took it meanwhile, then it
 *     gets the lowest free seat (its seat was a guess anyway);
 *   - a new visit takes the lowest seat that nobody holds and that no provisionally closed visit may want back;
 *     only when there is none, the seat of a provisionally closed visit. Open visits are never displaced.
 * Every new visit is marked as a guessed seat (legacy_visits); a later real context may move it once.
 * Kind = human except in the simulation pool. Returns null when there is no seat left (review, nothing written).
 */
export function legacyContext(e: SettledHandEvent, known: readonly KnownVisit[]): LegacyPlan | null {
  const byId = new Map(known.map(v => [v.id, v]));
  const participants = new Set(e.results.map(r => r.visitId));
  const closes = known.filter(v => v.open && v.guessed && !participants.has(v.id)).map(v => v.id);
  const held = new Set(known.filter(v => v.open && !closes.includes(v.id)).map(v => v.seat));
  const wanted = new Set(known.filter(v => v.provisional && !v.open && !participants.has(v.id)).map(v => v.seat));
  for (const id of closes) wanted.add(byId.get(id)!.seat);
  const seats = Array.from({ length: LEGACY_CAPACITY }, (_, s) => s);
  const reopens: LegacyPlan['reopens'] = [];
  for (const r of e.results) {
    const k = byId.get(r.visitId);
    if (!k || k.open || !k.provisional) continue;
    const seat = !held.has(k.seat) && k.seat < LEGACY_CAPACITY ? k.seat : seats.find(s => !held.has(s) && !wanted.has(s))
      ?? seats.find(s => !held.has(s));
    if (seat === undefined) return null;
    held.add(seat);
    reopens.push({ id: k.id, seat });
  }
  const out: LedgerContext = {
    v: CONTEXT_VERSION,
    instance: { roomCode: e.instanceId, tier: null, capacity: LEGACY_CAPACITY, openedMs: e.startedMs },
    players: [], visits: [],
  };
  for (const r of e.results) {
    out.players.push({ id: r.playerId, kind: e.pool === 'simulation' ? 'ai' : 'human', name: clean(r.playerId) });
    const k = byId.get(r.visitId);
    let seat = reopens.find(x => x.id === r.visitId)?.seat ?? k?.seat;
    if (seat === undefined) {
      seat = seats.find(s => !held.has(s) && !wanted.has(s)) ?? seats.find(s => !held.has(s));
      if (seat === undefined) return null;
      held.add(seat);
    }
    out.visits.push({ id: r.visitId, playerId: r.playerId, seat, joinedMs: e.startedMs, startChips: r.startChips });
  }
  return { context: out, closes, reopens };
}
