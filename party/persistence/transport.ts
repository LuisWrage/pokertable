/**
 * Outbox transport (Schritt 2F): room outbox -> global ledger (D1), driven by the room's Durable Object alarm.
 *
 *   hand settled ─► settleHand (room SQLite, one transaction: settlement + outbox row + context)
 *                └► onSettled ─► wake(): alarm in 250 ms (never later than an alarm already set)
 *   alarm ─► runTransport: drain up to `maxPerRun` due events, strictly in seq order per instance
 *          ├► ingestHand (D1, one atomic batch: registration + hand + results + awards + exits)
 *          ├► recordOutcome (room SQLite): applied/duplicate = acknowledged; error = backoff 1 s … 5 min;
 *          │   review/gap = instance halted for an operator. Every non-success is logged (no payload).
 *          └► next alarm: now + 250 ms while events are due, else the earliest retry, else the next prune.
 *
 * Exactly-once effect in the ledger comes from the ledger side (event_id / (instance, seq) keys, digest check),
 * not from the transport: the transport is at-least-once. A crash after the D1 commit but before the room
 * recorded the ack only means the next attempt is answered with 'duplicate' and acknowledged.
 */
import { diagnose, ingestHand, type D1Like } from './ingest';
import { drain, errorText, OUTBOX_LIMIT, pruneDelivered, RETENTION_MS, nextWakeMs, type IngestOutcome, type OutboxDelivery,
  type RoomStorageLike } from './outbox';

export type TransportLog = (line: Record<string, string | number | null>) => void;

export const WAKE_DELAY_MS = 250;
export const MAX_PER_RUN = 50;

/** The send function for drain(): D1 ingest plus one structured log line for every outcome that is not a success. */
export function ledgerSender(db: D1Like, room: string, log: TransportLog): (d: OutboxDelivery) => Promise<IngestOutcome> {
  return async (d) => {
    let outcome: IngestOutcome;
    try {
      outcome = await ingestHand(db, d);
    } catch (err) {
      outcome = { status: 'error', error: diagnose(err instanceof Error ? err.message : String(err)) };
    }
    if (outcome.status !== 'applied' && outcome.status !== 'duplicate') {
      log({
        evt: 'outbox_delivery', room, eventId: d.eventId, seq: d.seq, attempt: d.attempts + 1, status: outcome.status,
        detail: errorText(outcome.status === 'error' ? outcome.error : outcome.status === 'review' ? outcome.reason
          : `missing seq ${outcome.missingSeq}`),
      });
    }
    return outcome;
  };
}

/**
 * Make room when the outbox is full: acknowledged rows are already stored in the ledger, so the oldest of them
 * may go before the 7-day recovery window ends. Unacknowledged rows and rows of halted instances are never
 * deleted. Returns how many rows were removed.
 */
export function pruneForCapacity(storage: RoomStorageLike, batch = 512): number {
  const n = storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM settlement_outbox').toArray()[0]!.n;
  if (n < OUTBOX_LIMIT) return 0;
  const before = n;
  storage.sql.exec(`DELETE FROM settlement_outbox WHERE event_id IN (
    SELECT o.event_id FROM settlement_outbox o WHERE o.delivered_ms IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM outbox_halts h WHERE h.instance_id = o.instance_id)
    ORDER BY o.delivered_ms LIMIT ?)`, Math.max(batch, n - OUTBOX_LIMIT + 1));
  return before - storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM settlement_outbox').toArray()[0]!.n;
}

export interface TransportRun { sent: number; failed: number; nextAlarmMs: number | null }

/** One alarm run. Without a sender it only prunes (pre-2F behaviour, no retry alarm for pending rows). */
export async function runTransport(storage: RoomStorageLike, nowMs: number,
  send?: (d: OutboxDelivery) => Promise<IngestOutcome>, maxPerRun = MAX_PER_RUN,
  clock?: () => number): Promise<TransportRun> {
  let sent = 0, failed = 0;
  // Default clock: the alarm's start plus real elapsed time, so answers that arrive late are timed when they
  // arrive (Codex R13). Tests and the Worker can inject their own.
  const started = Date.now();
  const now = clock ?? (() => nowMs + Math.max(0, Date.now() - started));
  if (send) {
    const report = await drain(storage, nowMs, send, maxPerRun, now);
    sent = report.sent;
    failed = report.outcomes.filter(o => o.status !== 'applied' && o.status !== 'duplicate').length;
  }
  pruneDelivered(storage, nowMs);
  pruneForCapacity(storage);
  const firstAck = storage.sql.exec<{ t: number | null }>(`SELECT min(o.delivered_ms) AS t FROM settlement_outbox o
    WHERE o.delivered_ms IS NOT NULL AND NOT EXISTS (SELECT 1 FROM outbox_halts h WHERE h.instance_id = o.instance_id)`)
    .toArray()[0]!.t;
  const retry = send ? nextWakeMs(storage) : null;
  const due = Math.min(firstAck === null ? Infinity : firstAck + RETENTION_MS, retry ?? Infinity);
  return { sent, failed, nextAlarmMs: Number.isFinite(due) ? Math.max(nowMs + WAKE_DELAY_MS, due) : null };
}
