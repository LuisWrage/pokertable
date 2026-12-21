/**
 * Room side of the room -> shared DB data flow (Schritt 2B, Abschnitt 3). Competitive rooms enqueue locally; the 2F
 * transport (party/persistence/transport.ts) delivers when the Worker has a LEDGER_DB binding.
 *
 * Works on a minimal interface that a Durable Object's `ctx.storage` satisfies directly:
 *   storage.sql.exec(sql, ...bindings) -> iterable cursor with toArray()
 *   storage.transactionSync(fn)        -> runs fn atomically (DO SQLite rejects BEGIN/COMMIT in exec)
 *
 * Guarantees
 * - settleHand writes the durable room settlement row AND the outbox row in ONE transactionSync. Either both
 *   exist or neither. The digest is computed synchronously from the exact payload bytes that are committed.
 * - Per instance, delivery is strictly ordered by seq: only the lowest undelivered seq is ever offered.
 * - A row is marked delivered only after the global side acknowledged it ('applied' or 'duplicate').
 * - Failures back off exponentially (1 s, 2 s, 4 s ... capped at 5 min). 'review' halts the instance until an
 *   operator resumes it; 'gap' rewinds delivery to the missing seq if this room still has it, else halts.
 * - No timers: the caller sets a DO alarm to `nextWakeMs()` and passes its own clock into every call.
 */
import type { Migration } from './roomMigrations';
import { ROOM_MIGRATIONS } from './roomMigrations';
import { EVENT_SCHEMA_VERSION, encodeEvent, eventIdFor, validateEvent, type SettledAward, type SettledExit,
  type SettledHandEvent, type SettledResult, type Pool } from './event';
import { sha256Hex } from './digest';
import type { LedgerContext } from './context';

export type SqlValue = string | number | null | ArrayBuffer;
export interface SqlCursorLike<T> extends Iterable<T> { toArray(): T[] }
export interface SqlStorageLike {
  exec<T = Record<string, SqlValue>>(query: string, ...bindings: SqlValue[]): SqlCursorLike<T>;
}
export interface RoomStorageLike {
  sql: SqlStorageLike;
  transactionSync<T>(fn: () => T): T;
}

export type IngestOutcome =
  | { status: 'applied' }
  | { status: 'duplicate' }
  | { status: 'review'; reason: string }
  | { status: 'gap'; missingSeq: number }
  | { status: 'error'; error: string };

export const BACKOFF_BASE_MS = 1_000;
export const BACKOFF_CAP_MS = 5 * 60_000;

export function backoffMs(attempts: number): number {
  return Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, Math.min(attempts - 1, 30)));
}

const VERSION_TABLE = `CREATE TABLE IF NOT EXISTS room_schema_migrations (
  name TEXT PRIMARY KEY NOT NULL, applied_ms INTEGER NOT NULL
) STRICT`;

/** Apply pending room migrations in name order, each with its version row in one transaction. */
export function migrateRoom(storage: RoomStorageLike, nowMs: number, migrations: readonly Migration[] = ROOM_MIGRATIONS): string[] {
  storage.sql.exec(VERSION_TABLE);
  const done = new Set(storage.sql.exec<{ name: string }>('SELECT name FROM room_schema_migrations').toArray().map(r => r.name));
  const applied: string[] = [];
  for (const m of [...migrations].sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (done.has(m.name)) continue;
    storage.transactionSync(() => {
      storage.sql.exec(m.sql);
      storage.sql.exec('INSERT INTO room_schema_migrations(name, applied_ms) VALUES (?, ?)', m.name, nowMs);
    });
    applied.push(m.name);
  }
  return applied;
}

// Room-wide, including retained acknowledgements. Never discard an unacknowledged event.
export const OUTBOX_LIMIT = 10_000;
export function outboxFull(storage: RoomStorageLike): boolean {
  return storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM settlement_outbox').toArray()[0]!.n >= OUTBOX_LIMIT;
}

export interface SettleInput {
  instanceId: string;
  handId: string;
  pool: Pool;
  bigBlind: number;
  rake?: number;
  startedMs: number;
  settledMs: number;
  results: SettledResult[];
  awards: SettledAward[];
  exits?: SettledExit[];
  /** Registration data for the global ledger (2F). Frozen in the outbox row, never part of the digest. */
  context?: LedgerContext;
  /** End stacks to restore the table after a restart (room-local only, not part of the event). */
  stacks: Record<string, number>;
}

export interface SettleResult { eventId: string; seq: number; digest: string; created: boolean }

/**
 * Durably settle a finished hand and enqueue its event, atomically. Calling it again for the same hand with the
 * same content returns the existing row (created=false); different content throws (the hand is already final).
 */
export function settleHand(storage: RoomStorageLike, input: SettleInput, nowMs: number): SettleResult {
  return storage.transactionSync(() => {
    const eventId = eventIdFor(input.instanceId, input.handId);
    const existing = storage.sql.exec<{ seq: number; digest: string }>(
      'SELECT seq, digest FROM room_settlements WHERE instance_id = ? AND hand_id = ?', input.instanceId, input.handId,
    ).toArray()[0];
    const seq = existing?.seq ?? (storage.sql.exec<{ n: number }>(
      'SELECT coalesce(max(seq), 0) + 1 AS n FROM room_settlements WHERE instance_id = ?', input.instanceId,
    ).toArray()[0]!.n);
    const event: SettledHandEvent = {
      v: EVENT_SCHEMA_VERSION, eventId, instanceId: input.instanceId, handId: input.handId, pool: input.pool, seq,
      bigBlind: input.bigBlind, startedMs: input.startedMs, settledMs: input.settledMs,
      // Preserve the exact digest of legacy no-rake hands on replay.
      ...(input.rake === undefined || input.rake === 0 ? {} : { rake: input.rake }),
      results: input.results, awards: input.awards, exits: input.exits ?? [],
    };
    const errors = validateEvent(event);
    if (errors.length) throw new Error(`invalid settlement ${eventId}: ${errors.join(', ')}`);
    const { payload, digest } = encodeEvent(event);
    if (existing) {
      if (existing.digest !== digest) throw new Error(`hand ${eventId} already settled with different content`);
      return { eventId, seq, digest, created: false };
    }
    // A replay of the last available slot must still succeed after a lost commit acknowledgement.
    if (outboxFull(storage)) throw new Error('room outbox full');
    storage.sql.exec(
      'INSERT INTO room_settlements(instance_id, hand_id, seq, event_id, digest, settled_ms, stacks, rake) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      input.instanceId, input.handId, seq, eventId, digest, input.settledMs, JSON.stringify(input.stacks), input.rake ?? 0,
    );
    storage.sql.exec(
      `INSERT INTO settlement_outbox(event_id, instance_id, hand_id, seq, schema_version, payload, created_ms, attempts, retry_ms, delivered_ms, context)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, NULL, ?)`,
      eventId, input.instanceId, input.handId, seq, EVENT_SCHEMA_VERSION, payload, nowMs, nowMs,
      input.context ? JSON.stringify(input.context) : null,
    );
    return { eventId, seq, digest, created: true };
  });
}

export interface OutboxDelivery {
  eventId: string;
  instanceId: string;
  seq: number;
  payload: string;
  /** The immutable room receipt (room_settlements.digest), never recomputed from the outbox bytes. */
  digest: string;
  attempts: number;
  /** Frozen registration context (JSON) or null for rows settled before 2F. */
  context: string | null;
  /** Set when the outbox row does not match its room receipt (Codex R1): never sent, goes to review. */
  integrity?: string | null;
}

interface OutboxRow {
  event_id: string; instance_id: string; hand_id: string; seq: number; schema_version: number; payload: string;
  attempts: number; retry_ms: number; context: string | null;
  r_event: string | null; r_instance: string | null; r_hand: string | null; r_seq: number | null; r_digest: string | null;
}

const HEAD_SQL = `SELECT o.event_id, o.instance_id, o.seq, o.retry_ms FROM settlement_outbox o
  WHERE o.delivered_ms IS NULL
    AND o.seq = (SELECT min(x.seq) FROM settlement_outbox x WHERE x.instance_id = o.instance_id AND x.delivered_ms IS NULL)
    AND NOT EXISTS (SELECT 1 FROM outbox_halts h WHERE h.instance_id = o.instance_id)`;

/** Compare an outbox row with its receipt and with the identity fields inside its own payload. */
function integrityOf(row: OutboxRow): string | null {
  if (row.r_digest === null) return 'room receipt missing';
  if (row.r_event !== row.event_id || row.r_instance !== row.instance_id || row.r_hand !== row.hand_id || row.r_seq !== row.seq) {
    return 'outbox row does not match its room receipt';
  }
  if (sha256Hex(row.payload) !== row.r_digest) return 'payload does not match the room receipt digest';
  let p: Record<string, unknown>;
  try { p = JSON.parse(row.payload) as Record<string, unknown>; } catch { return 'payload is not JSON'; }
  if (typeof p !== 'object' || p === null || p.eventId !== row.event_id || p.instanceId !== row.instance_id
    || p.handId !== row.hand_id || p.seq !== row.seq || p.v !== row.schema_version) {
    return 'payload identity does not match its outbox row';
  }
  return null;
}

const ROW_SQL = `SELECT o.event_id, o.instance_id, o.hand_id, o.seq, o.schema_version, o.payload,
    o.attempts, o.retry_ms, o.context, s.event_id AS r_event, s.instance_id AS r_instance, s.hand_id AS r_hand,
    s.seq AS r_seq, s.digest AS r_digest
  FROM settlement_outbox o LEFT JOIN room_settlements s ON s.event_id = o.event_id`;

function toDelivery(row: OutboxRow): OutboxDelivery {
  return { eventId: row.event_id, instanceId: row.instance_id, seq: row.seq, payload: row.payload,
    digest: row.r_digest ?? sha256Hex(row.payload), attempts: row.attempts, context: row.context ?? null,
    integrity: integrityOf(row) };
}

/** The next event to send: the head of some non-halted instance whose retry time has come. */
export function nextDelivery(storage: RoomStorageLike, nowMs: number): OutboxDelivery | null {
  // LEFT JOIN: a head without a receipt must surface (and halt), not disappear from the queue.
  const head = storage.sql.exec<{ event_id: string }>(
    `${HEAD_SQL} AND o.retry_ms <= ? ORDER BY o.retry_ms, o.instance_id LIMIT 1`, nowMs).toArray()[0];
  if (!head) return null;
  const row = storage.sql.exec<OutboxRow>(`${ROW_SQL} WHERE o.event_id = ?`, head.event_id).toArray()[0];
  return row ? toDelivery(row) : null;
}

/** The lowest undelivered row of one instance, halted or not, due or not (operator checks). */
export function headOf(storage: RoomStorageLike, instanceId: string): OutboxDelivery | null {
  const row = storage.sql.exec<OutboxRow>(`${ROW_SQL} WHERE o.instance_id = ? AND o.delivered_ms IS NULL
    ORDER BY o.seq LIMIT 1`, instanceId).toArray()[0];
  return row ? toDelivery(row) : null;
}

/**
 * Null when the room holds every seq in [fromSeq, toSeq) of the instance, each matching its receipt; otherwise a
 * short reason (operator check before a gap resume, Codex re-review O2).
 */
export function rowsIntact(storage: RoomStorageLike, instanceId: string, fromSeq: number, toSeq: number): string | null {
  if (fromSeq >= toSeq) return fromSeq === toSeq ? null : 'ledger is ahead of the head';
  const rows = storage.sql.exec<OutboxRow>(`${ROW_SQL} WHERE o.instance_id = ? AND o.seq >= ? AND o.seq < ? ORDER BY o.seq`,
    instanceId, fromSeq, toSeq).toArray();
  for (let i = 0, want = fromSeq; want < toSeq; i++, want++) {
    if (rows[i]?.seq === want) continue;
    return i === 0 ? `room keeps only from ${rows[0]?.seq ?? toSeq}` : `room cannot resend seq ${want}`;
  }
  for (const r of rows) {
    const bad = integrityOf(r);
    if (bad) return `seq ${r.seq}: ${bad}`;
  }
  return null;
}

/** When the DO alarm should fire next (null = nothing pending or everything halted). */
export function nextWakeMs(storage: RoomStorageLike): number | null {
  const row = storage.sql.exec<{ t: number | null }>(`SELECT min(retry_ms) AS t FROM (${HEAD_SQL})`).toArray()[0];
  return row?.t ?? null;
}

/**
 * Record the answer to one delivery attempt. The answer only counts while that attempt is still current: the row
 * is undelivered, still the head of its instance, the instance is not halted, and its attempt counter is the one
 * the delivery was made with. A late answer (Codex R5) is ignored. Returns whether it was recorded.
 */
export function recordOutcome(storage: RoomStorageLike, delivery: OutboxDelivery, outcome: IngestOutcome, nowMs: number): boolean {
  return storage.transactionSync(() => {
    const current = storage.sql.exec<{ n: number }>(`SELECT count(*) AS n FROM settlement_outbox o
      WHERE o.event_id = ? AND o.delivered_ms IS NULL AND o.attempts = ?
        AND o.seq = (SELECT min(x.seq) FROM settlement_outbox x WHERE x.instance_id = o.instance_id AND x.delivered_ms IS NULL)
        AND NOT EXISTS (SELECT 1 FROM outbox_halts h WHERE h.instance_id = o.instance_id)`,
      delivery.eventId, delivery.attempts).toArray()[0]!.n;
    if (!current) return false;
    const attempts = delivery.attempts + 1;
    switch (outcome.status) {
      case 'applied':
      case 'duplicate':
        storage.sql.exec(`UPDATE settlement_outbox SET delivered_ms = ?, attempts = ?, last_attempt_ms = ?
          WHERE event_id = ? AND delivered_ms IS NULL`, nowMs, attempts, nowMs, delivery.eventId);
        return true;
      case 'error':
        storage.sql.exec('UPDATE settlement_outbox SET attempts = ?, retry_ms = ?, last_error = ?, last_attempt_ms = ? WHERE event_id = ?',
          attempts, nowMs + backoffMs(attempts), errorText(outcome.error), nowMs, delivery.eventId);
        return true;
      case 'review':
        storage.sql.exec('UPDATE settlement_outbox SET attempts = ?, last_error = ?, last_attempt_ms = ? WHERE event_id = ?',
          attempts, errorText(`review: ${outcome.reason}`), nowMs, delivery.eventId);
        halt(storage, delivery, 'review', outcome.reason, nowMs);
        return true;
      case 'gap': {
        storage.sql.exec('UPDATE settlement_outbox SET attempts = ?, last_error = ?, last_attempt_ms = ? WHERE event_id = ?',
          attempts, errorText(`gap: ledger expects seq ${outcome.missingSeq}`), nowMs, delivery.eventId);
        const have = storage.sql.exec<{ n: number }>(
          'SELECT count(*) AS n FROM settlement_outbox WHERE instance_id = ? AND seq >= ? AND seq < ?',
          delivery.instanceId, outcome.missingSeq, delivery.seq).toArray()[0]!.n;
        if (outcome.missingSeq >= delivery.seq || have !== delivery.seq - outcome.missingSeq) {
          halt(storage, delivery, 'gap', `global expects seq ${outcome.missingSeq}, room cannot resend it`, nowMs);
          return true;
        }
        // The shared DB lost acknowledged events (e.g. restored from a backup): resend from the missing seq.
        storage.sql.exec('UPDATE settlement_outbox SET delivered_ms = NULL, retry_ms = ? WHERE instance_id = ? AND seq >= ?',
          nowMs, delivery.instanceId, outcome.missingSeq);
        return true;
      }
    }
    return false;
  });
}

/** Operator-facing error text: one line, bounded, never the payload. */
export function errorText(message: string): string {
  return message.replace(/\s+/g, ' ').trim().slice(0, 300);
}

function halt(storage: RoomStorageLike, d: OutboxDelivery, reason: 'review' | 'gap', detail: string, nowMs: number) {
  storage.sql.exec(
    'INSERT INTO outbox_halts(instance_id, event_id, reason, detail, at_ms) VALUES (?, ?, ?, ?, ?) ON CONFLICT(instance_id) DO NOTHING',
    d.instanceId, d.eventId, reason, errorText(detail), nowMs);
}

/** Operator action after a review: lift the halt; delivery resumes with the same head. */
export function resumeInstance(storage: RoomStorageLike, instanceId: string, nowMs: number): void {
  storage.transactionSync(() => {
    storage.sql.exec('DELETE FROM outbox_halts WHERE instance_id = ?', instanceId);
    storage.sql.exec('UPDATE settlement_outbox SET retry_ms = ? WHERE instance_id = ? AND delivered_ms IS NULL', nowMs, instanceId);
  });
}

export interface DrainReport { sent: number; outcomes: Array<{ eventId: string; status: IngestOutcome['status'] }> }

/**
 * Deliver due events one by one (bounded by maxPerRun). `send` performs the transport (RPC to the ingest
 * Worker/DO) and may throw; a throw counts as a transient error. Run only one drain per room at a time (the DO
 * alarm); a concurrent duplicate send is harmless because ingest acks identical digests.
 */
export async function drain(
  storage: RoomStorageLike, nowMs: number, send: (d: OutboxDelivery) => Promise<IngestOutcome>, maxPerRun = 20,
  clock: () => number = () => nowMs,
): Promise<DrainReport> {
  const report: DrainReport = { sent: 0, outcomes: [] };
  for (let i = 0; i < maxPerRun; i++) {
    const d = nextDelivery(storage, Math.max(nowMs, clock()));
    if (!d) break;
    let outcome: IngestOutcome;
    if (d.integrity) {
      // Local tampering or corruption: never offer these bytes to the ledger (Codex R1).
      outcome = { status: 'review', reason: `local integrity: ${d.integrity}` };
    } else {
      try {
        outcome = await send(d);
      } catch {
        outcome = { status: 'error', error: 'send failed' };
      }
    }
    // Fresh time after the answer (Codex R13): a slow failure must still back off from when it ended.
    recordOutcome(storage, d, outcome, clock());
    report.sent += 1;
    report.outcomes.push({ eventId: d.eventId, status: outcome.status });
  }
  return report;
}

export const RETENTION_MS = 7 * 86_400_000;

/** Keep the settlement/sequence ledger forever. Keep acknowledged payloads for a recovery window. */
export function pruneDelivered(storage: RoomStorageLike, now: number): void {
  storage.sql.exec(`DELETE FROM settlement_outbox WHERE event_id IN (
    SELECT o.event_id FROM settlement_outbox o WHERE o.delivered_ms <= ?
    AND NOT EXISTS (SELECT 1 FROM outbox_halts h WHERE h.instance_id=o.instance_id)
    ORDER BY o.delivered_ms LIMIT 128)`, now - RETENTION_MS);
}

/** Pre-2F helper kept for tests. The Worker uses runTransport (transport.ts). No sender = no retry alarm. */
export async function maintainOutbox(storage: RoomStorageLike, now: number,
  send?: (d: OutboxDelivery) => Promise<IngestOutcome>): Promise<number | null> {
  if (send) await drain(storage, now, send);
  pruneDelivered(storage, now);
  const first = storage.sql.exec<{ t: number | null }>(`SELECT min(o.delivered_ms) AS t FROM settlement_outbox o
    WHERE o.delivered_ms IS NOT NULL AND NOT EXISTS (SELECT 1 FROM outbox_halts h WHERE h.instance_id=o.instance_id)`).toArray()[0]!.t;
  const due = Math.min(first === null ? Infinity : first + RETENTION_MS, (send && nextWakeMs(storage)) ?? Infinity);
  return Number.isFinite(due) ? Math.max(now + 250, due) : null;
}

export interface OutboxStatus {
  pending: number;
  delivered: number;
  /** Age of the oldest unacknowledged event (ms), null if none. */
  oldestPendingAgeMs: number | null;
  halted: Array<{ instanceId: string; eventId: string; reason: string; detail: string | null }>;
  lastError: { eventId: string; attempts: number; error: string; atMs: number } | null;
  full: boolean;
}

/** Operator view of one room's outbox (counts only, never payloads). */
export function outboxStatus(storage: RoomStorageLike, nowMs: number): OutboxStatus {
  const c = storage.sql.exec<{ pending: number; delivered: number; oldest: number | null }>(`SELECT
    sum(delivered_ms IS NULL) AS pending, sum(delivered_ms IS NOT NULL) AS delivered,
    min(CASE WHEN delivered_ms IS NULL THEN created_ms END) AS oldest FROM settlement_outbox`).toArray()[0]!;
  const halted = storage.sql.exec<{ instance_id: string; event_id: string; reason: string; detail: string | null }>(
    'SELECT instance_id, event_id, reason, detail FROM outbox_halts ORDER BY at_ms').toArray()
    .map(h => ({ instanceId: h.instance_id, eventId: h.event_id, reason: h.reason, detail: h.detail }));
  const e = storage.sql.exec<{ event_id: string; attempts: number; last_error: string; last_attempt_ms: number }>(
    `SELECT event_id, attempts, last_error, last_attempt_ms FROM settlement_outbox
     WHERE delivered_ms IS NULL AND last_error IS NOT NULL ORDER BY last_attempt_ms DESC LIMIT 1`).toArray()[0];
  const pending = c.pending ?? 0;
  const delivered = c.delivered ?? 0;
  return {
    pending, delivered,
    oldestPendingAgeMs: c.oldest === null ? null : Math.max(0, nowMs - c.oldest),
    halted,
    lastError: e ? { eventId: e.event_id, attempts: e.attempts, error: e.last_error, atMs: e.last_attempt_ms } : null,
    full: pending + delivered >= OUTBOX_LIMIT,
  };
}
