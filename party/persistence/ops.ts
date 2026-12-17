/**
 * Internal operations path for the outbox transport (decision 4, luis 17.12.2026; Codex review risk 6).
 *
 * Three actions per room: status (counts, halts, last error, never payloads), resume after a review/gap halt, and
 * wake (set the transport alarm). Resume is only allowed after checks:
 *   - the instance is halted, and on the SAME event the operator saw (expectedEventId), so a stale click never
 *     lifts a newer halt;
 *   - the head row still matches its immutable room receipt (digest and identity, see outbox.ts integrityOf);
 *   - if the ledger is reachable: it does not hold this event with a different digest, and for a gap halt the
 *     ledger's next expected seq is one this room can still send.
 * The Worker exposes this only behind an operator token (worker/index.ts, off without OPS_TOKEN) and logs every
 * call. Pure functions here so they are testable without the platform.
 */
import type { D1Like } from './ingest';
import { headOf, outboxStatus, resumeInstance, type OutboxStatus, type RoomStorageLike } from './outbox';

export interface OpsResult { ok: boolean; reason: string }

export async function checkedResume(storage: RoomStorageLike, instanceId: string, expectedEventId: string, nowMs: number,
  ledger?: D1Like): Promise<OpsResult> {
  const halt = storage.sql.exec<{ event_id: string; reason: string }>(
    'SELECT event_id, reason FROM outbox_halts WHERE instance_id = ?', instanceId).toArray()[0];
  if (!halt) return { ok: false, reason: 'not halted' };
  if (halt.event_id !== expectedEventId) return { ok: false, reason: 'halt is on another event' };
  const head = headOf(storage, instanceId);
  if (!head) return { ok: false, reason: 'no undelivered head' };
  if (head.integrity) return { ok: false, reason: `head fails the receipt check: ${head.integrity}` };
  if (ledger) {
    let row: { digest: string | null; last_seq: number } | null;
    try {
      row = await ledger.prepare(`SELECT (SELECT digest FROM hands WHERE event_id = ?1) AS digest,
        (SELECT coalesce(max(seq), 0) FROM hands WHERE instance_id = ?2) AS last_seq`)
        .bind(head.eventId, instanceId).first<{ digest: string | null; last_seq: number }>();
    } catch {
      return { ok: false, reason: 'ledger unreachable, resume refused' };
    }
    if (row?.digest && row.digest !== head.digest) return { ok: false, reason: 'ledger holds this event with another digest' };
    const lowest = storage.sql.exec<{ s: number | null }>(
      'SELECT min(seq) AS s FROM settlement_outbox WHERE instance_id = ?', instanceId).toArray()[0]?.s ?? null;
    if (row && !row.digest && lowest !== null && row.last_seq + 1 < lowest) {
      return { ok: false, reason: `ledger expects seq ${row.last_seq + 1}, room keeps only from ${lowest}` };
    }
  }
  resumeInstance(storage, instanceId, nowMs);
  return { ok: true, reason: halt.reason === 'gap' ? 'resumed after gap' : 'resumed after review' };
}

export function opsStatus(storage: RoomStorageLike, nowMs: number): OutboxStatus {
  return outboxStatus(storage, nowMs);
}

/** Constant-time comparison of the operator token (no early exit on the first differing byte). */
export function tokenMatches(given: string | null, expected: string | undefined): boolean {
  if (!expected || expected.length < 32 || !given) return false;
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(expected);
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diff |= (a[i] ?? 0) ^ b[i]!;
  return diff === 0;
}

/**
 * Decision 3: rows of a matchmaker room (`COMP-<TIER>-M<P|R>…`) whose pool differs from the pool in its code.
 * Before the R11 fix such a room could settle practice hands with simulated opponents when a player was seated
 * before the matchmaker attached (cold start, restart after a deploy, eviction). Read-only count for operators.
 * Only rows still kept in the room outbox can be counted (acknowledged rows are pruned after 7 days).
 */
export function poolMismatches(storage: RoomStorageLike, codePool: 'practice' | 'ranked' | null): { rows: number; firstSeq: number | null } {
  if (!codePool) return { rows: 0, firstSeq: null };
  const r = storage.sql.exec<{ n: number; first: number | null }>(`SELECT count(*) AS n, min(seq) AS first FROM settlement_outbox
    WHERE json_extract(payload, '$.pool') <> ?`, codePool).toArray()[0];
  return { rows: r?.n ?? 0, firstSeq: r?.first ?? null };
}
