/**
 * Registration context of a settled hand (Schritt 2F). The global ledger stores a hand only when its table
 * instance, players and visits exist (foreign keys). The room knows them; the event does not carry them, and
 * changing the event would change every digest. So the room freezes this context next to the event in its
 * outbox row (settlement_outbox.context) and the transport sends both.
 *
 * Rows settled before 2F have no context. ledgerContext() then derives a conservative one from the event
 * alone, so old rows can still be delivered instead of halting the outbox.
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

/**
 * The context the transport actually sends: every participant of the event gets a player and a visit entry.
 * Stored values win; anything missing is derived from the event (seat = position in results, kind = human
 * except in the simulation pool, joined = hand start).
 */
export function ledgerContext(e: SettledHandEvent, stored: LedgerContext | null): LedgerContext {
  const players = new Map((stored?.players ?? []).map(p => [p.id, p]));
  const visits = new Map((stored?.visits ?? []).map(v => [v.id, v]));
  const out: LedgerContext = {
    v: CONTEXT_VERSION,
    instance: stored?.instance ?? { roomCode: e.instanceId, tier: null, capacity: 6, openedMs: e.startedMs },
    players: [],
    visits: [],
  };
  e.results.forEach((r, i) => {
    const p = players.get(r.playerId);
    out.players.push({ id: r.playerId, kind: p?.kind ?? (e.pool === 'simulation' ? 'ai' : 'human'), name: clean(p?.name ?? r.playerId) });
    const v = visits.get(r.visitId);
    out.visits.push({
      id: r.visitId, playerId: r.playerId,
      seat: v?.seat ?? i,
      joinedMs: Math.min(v?.joinedMs ?? e.startedMs, e.startedMs),
      startChips: v?.startChips ?? r.startChips,
    });
  });
  return out;
}

export function parseContext(raw: string | null | undefined): LedgerContext | null {
  if (!raw) return null;
  try {
    const c = JSON.parse(raw) as LedgerContext;
    return c && c.v === CONTEXT_VERSION && c.instance && Array.isArray(c.players) && Array.isArray(c.visits) ? c : null;
  } catch {
    return null;
  }
}
