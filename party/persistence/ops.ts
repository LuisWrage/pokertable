/**
 * Internal operations path for the outbox transport (decision 4, luis 17.12.2026; Codex review risk 6).
 *
 * Three actions per room: status (counts, halts, last error, never payloads), resume after a review/gap halt, and
 * wake (set the transport alarm). Resume is fail-closed (Codex re-review O1-O4, P1):
 *   - the instance is halted on the SAME event the operator saw (expectedEventId), and that event is still the
 *     actual head of the instance (O4);
 *   - the head row still matches its immutable room receipt (digest and identity, see outbox.ts integrityOf);
 *   - a ledger binding exists and answers (O3). Without one nothing can be checked, so nothing is released;
 *   - a dry run of the real delivery (ingestHand with probe, global migration 0007) passes against the ledger as it
 *     is now. An unchanged deterministic conflict (pool, kind, seat, chip chain, digest) is reported, not
 *     "resolved" by a resume that halts again at once (P1). A gap is only accepted if the room still holds every
 *     row from the ledger's next seq up to the head, each with a valid receipt (O2);
 *   - after the await, in ONE synchronous room transaction: the halt row and the head are exactly the ones
 *     checked (same event, time, reason, attempt counter = halt generation), and only that halt is deleted (O1).
 * The Worker exposes this only behind an operator token (worker/index.ts, off without OPS_TOKEN) and logs every
 * call. Pure functions here so they are testable without the platform.
 */
import { ingestHand, type D1Like } from './ingest';
import { headOf, outboxStatus, rowsIntact, type OutboxDelivery, type OutboxStatus, type RoomStorageLike } from './outbox';

export interface OpsResult {
  ok: boolean;
  reason: string;
  /** opsResume only: the halt was lifted, even if a later step (the alarm) failed. */
  resumed?: boolean;
  /** A transient failure: the same call may succeed later (HTTP 503 instead of 409). */
  retryable?: boolean;
}

interface HaltRow { event_id: string; reason: string; detail: string | null; at_ms: number }

const haltOf = (storage: RoomStorageLike, instanceId: string) => storage.sql.exec<HaltRow>(
  'SELECT event_id, reason, detail, at_ms FROM outbox_halts WHERE instance_id = ?', instanceId).toArray()[0] ?? null;

/** Synchronous preconditions. Re-run unchanged inside the final transaction. */
function precheck(storage: RoomStorageLike, instanceId: string, expectedEventId: string):
  { ok: true; halt: HaltRow; head: OutboxDelivery } | { ok: false; reason: string } {
  const halt = haltOf(storage, instanceId);
  if (!halt) return { ok: false, reason: 'not halted' };
  if (halt.event_id !== expectedEventId) return { ok: false, reason: 'halt is on another event' };
  const head = headOf(storage, instanceId);
  if (!head) return { ok: false, reason: 'no undelivered head' };
  if (head.eventId !== halt.event_id) return { ok: false, reason: `halted event is not the head (head ${head.eventId})` };
  if (head.integrity) return { ok: false, reason: `head fails the receipt check: ${head.integrity}` };
  return { ok: true, halt, head };
}

export async function checkedResume(storage: RoomStorageLike, instanceId: string, expectedEventId: string, nowMs: number,
  ledger?: D1Like): Promise<OpsResult> {
  const before = precheck(storage, instanceId, expectedEventId);
  if (!before.ok) return before;
  if (!ledger) return { ok: false, reason: 'no ledger binding, resume refused' };
  const { halt, head } = before;
  let probe;
  try {
    probe = await ingestHand(ledger, head, { probe: true });
  } catch {
    probe = { status: 'error' as const, error: 'probe failed' };
  }
  switch (probe.status) {
    case 'error':
      return { ok: false, reason: 'ledger unreachable, resume refused', retryable: true };
    case 'review':
      if (probe.reason.startsWith(`event ${head.eventId} already stored with a different digest`)) {
        return { ok: false, reason: 'ledger holds this event with another digest' };
      }
      return { ok: false, reason: `conflict unchanged: ${probe.reason}` };
    case 'gap': {
      const missing = rowsIntact(storage, instanceId, probe.missingSeq, head.seq);
      if (missing !== null) return { ok: false, reason: `ledger expects seq ${probe.missingSeq}, ${missing}` };
      break;
    }
    case 'applied':
    case 'duplicate':
      break;
  }
  // Everything above may be stale by now: another operator, a delivery or a new halt can have happened.
  return storage.transactionSync((): OpsResult => {
    const now = precheck(storage, instanceId, expectedEventId);
    if (!now.ok) return { ok: false, reason: `changed during the check: ${now.reason}` };
    if (now.halt.at_ms !== halt.at_ms || now.halt.reason !== halt.reason || now.halt.detail !== halt.detail
      || now.head.attempts !== head.attempts || now.head.digest !== head.digest) {
      return { ok: false, reason: 'changed during the check: halt or head is newer' };
    }
    storage.sql.exec('DELETE FROM outbox_halts WHERE instance_id = ? AND event_id = ? AND at_ms = ? AND reason = ?',
      instanceId, halt.event_id, halt.at_ms, halt.reason);
    if (haltOf(storage, instanceId)) throw new Error('resume: halt row was not removed');
    storage.sql.exec('UPDATE settlement_outbox SET retry_ms = ? WHERE instance_id = ? AND delivered_ms IS NULL', nowMs, instanceId);
    return { ok: true, reason: halt.reason === 'gap' ? 'resumed after gap' : 'resumed after review' };
  });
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
