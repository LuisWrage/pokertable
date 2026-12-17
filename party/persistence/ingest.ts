/**
 * Global side of the room -> shared DB data flow, written for Cloudflare D1 (Schritt 2B, Abschnitt 3).
 * 2F: called by the room's outbox transport (worker/index.ts) when the Worker has a LEDGER_DB binding. There is no
 * such binding in wrangler.jsonc yet, so production does not call this; wrangler.ledger-local.jsonc binds a local D1.
 *
 * D1 has no interactive transactions (BEGIN/COMMIT are rejected). `db.batch([...])` is atomic but cannot run
 * JavaScript between its statements. Therefore:
 *
 *   1. ONE read: digest of an existing hands row with this event_id, any other event already occupying the
 *      (instance, seq) or (instance, hand) slot, and the instance's last seq.
 *   2. Decide in JS: same event + same digest -> 'duplicate' (ack, nothing written); same event + different
 *      digest -> 'review' (halt, nothing written); seq > last + 1 -> 'gap' with the missing seq.
 *   3. ONE atomic batch whose FIRST statement is the ingest_guard (global migration 0005). The guard re-checks
 *      slot, contiguous seq, pool, player kinds, known visits and the chip chain inside the batch and RAISEs on any
 *      conflict, so the whole batch (registration included) rolls back: a concurrent writer between step 1 and 3
 *      can never cause a partial write, a double write or closed visits of the winner (Codex review R2).
 *   4. On a guard or constraint error, re-read and classify (raced duplicate / review / gap); otherwise review.
 *      Errors are reported as neutral diagnoses (diagnose()), never as provider text (R12).
 *
 * Serialization choice: events of one table instance are delivered strictly in seq order by that room's single
 * outbox (party/persistence/outbox.ts), so per-instance decisions never race in practice; the guards make the
 * rare redelivery overlap harmless. Decisions that span instances are NOT made here. They go through one
 * dedicated Durable Object acting as serializer, which can hold an interactive transaction in its own SQLite:
 *   - seat reservation races across tables of a bracket (read free seats, pick, reserve) -> matchmaking DO;
 *     D1 only backs it with the partial unique indexes one_occupant / one_seat as a last line of defence.
 *   - rating projection: a player's rating depends on hands from different instances (read current rating and
 *     open block, compute, write) -> one rating-ledger DO runs RatingEngine and writes its effects with
 *     `ratingEffectStatements` (all guarded by their natural keys, so replays are idempotent).
 *   - sum conservation across a visit: the guard checks start of hand n+1 = end of hand n for every visit without
 *     refill rows (R7). Refills are not yet transported (competitive tables have none); a visit with refills is
 *     not chain-checked until they are. Per-hand conservation is validated here again (validateEvent).
 */
import type { SettledHandEvent } from './event';
import { eventShapeErrors, validateEvent } from './event';
import { sha256Hex } from './digest';
import { checkContext, legacyContext, type LedgerContext } from './context';
import type { IngestOutcome } from './outbox';
import type { RatingEffect } from '../rating/rating';
import { seasonAt, seasonByIndex, SEASON_ANCHOR_MS } from '../rating/rating';

export interface D1PreparedLike {
  bind(...values: unknown[]): D1PreparedLike;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number } }>;
}
export interface D1Like {
  prepare(sql: string): D1PreparedLike;
  /** Atomic: all statements commit together or none does. */
  batch(statements: D1PreparedLike[]): Promise<Array<{ meta: { changes: number } }>>;
}

export interface IngestOptions { anchorMs?: number }

interface ReadRow { same_digest: string | null; slot_event: string | null; last_seq: number }

const READ_SQL = `SELECT
  (SELECT digest FROM hands WHERE event_id = ?1) AS same_digest,
  (SELECT event_id FROM hands WHERE instance_id = ?2 AND event_id <> ?1 AND (seq = ?3 OR hand_id = ?4) LIMIT 1) AS slot_event,
  (SELECT coalesce(max(seq), 0) FROM hands WHERE instance_id = ?2) AS last_seq`;

function classify(read: ReadRow, e: SettledHandEvent, digest: string): IngestOutcome | null {
  if (read.same_digest !== null) {
    return read.same_digest === digest ? { status: 'duplicate' }
      : { status: 'review', reason: `event ${e.eventId} already stored with a different digest` };
  }
  if (read.slot_event !== null) return { status: 'review', reason: `slot of seq ${e.seq} held by ${read.slot_event}` };
  if (e.seq > read.last_seq + 1) return { status: 'gap', missingSeq: read.last_seq + 1 };
  if (e.seq <= read.last_seq) return { status: 'review', reason: `seq ${e.seq} behind last ${read.last_seq}` };
  return null;
}

/** Guarded insert of a season window unless any season already overlaps it (the season_window trigger aborts). */
export function seasonStatement(db: D1Like, startedMs: number, anchorMs = SEASON_ANCHOR_MS): D1PreparedLike | null {
  const s = seasonAt(startedMs, anchorMs);
  if (!s) return null;
  return db.prepare(`INSERT INTO seasons(id, start_ms, end_ms, frozen_ms) SELECT ?1, ?2, ?3, NULL
    WHERE NOT EXISTS (SELECT 1 FROM seasons WHERE start_ms < ?3 AND end_ms > ?2)`).bind(s.id, s.startMs, s.endMs);
}

/**
 * The first statement of every ingest batch (global migration 0005). It stores nothing; it aborts the whole batch
 * with an SQL error ('ingest guard: ...') when the slot is taken, the seq is not contiguous, the pool or a player
 * kind contradicts the ledger, a known visit changed seat/player or is closed, or the chip chain of a visit
 * breaks. Because it runs before any registration, a refused or raced delivery changes nothing (Codex R2, R7, R8).
 */
export function guardStatement(db: D1Like, e: SettledHandEvent, ctx: LedgerContext | null, legacy = false): D1PreparedLike {
  return db.prepare(`INSERT INTO ingest_guard(event_id, instance_id, hand_id, seq, pool, results, players, visits)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`)
    .bind(e.eventId, e.instanceId, e.handId, e.seq, e.pool,
      JSON.stringify(e.results.map(r => ({ playerId: r.playerId, visitId: r.visitId, startChips: r.startChips }))),
      // A legacy context only guesses kinds: send NULL so the guard never compares a guess (decision 1A).
      JSON.stringify((ctx?.players ?? []).map(p => ({ id: p.id, kind: legacy ? null : p.kind }))),
      JSON.stringify((ctx?.visits ?? []).map(v => ({ id: v.id, playerId: v.playerId, seat: v.seat }))));
}

export function handStatements(db: D1Like, e: SettledHandEvent, digest: string, anchorMs = SEASON_ANCHOR_MS): D1PreparedLike[] {
  const results = JSON.stringify(e.results.map(r => ({ ...r, showdown: r.showdown ? 1 : 0 })));
  const statements: D1PreparedLike[] = [];
  const season = seasonStatement(db, e.startedMs, anchorMs);
  if (season) statements.push(season);
  // Plain insert: the guard already checked the slot; any remaining conflict raises and rolls the batch back.
  // The pool/instance match itself is enforced by the hands -> table_instances FK.
  statements.push(db.prepare(`INSERT INTO hands(event_id, instance_id, hand_id, pool, seq, bb, started_ms, settled_ms, digest, rake)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`)
    .bind(e.eventId, e.instanceId, e.handId, e.pool, e.seq, e.bigBlind, e.startedMs, e.settledMs, digest, e.rake ?? 0));
  const mine = `EXISTS (SELECT 1 FROM hands WHERE event_id = ?1 AND digest = ?2)`;
  statements.push(db.prepare(`INSERT INTO results(event_id, instance_id, player_id, visit_id, start_chips, committed, returned, end_chips, showdown)
    SELECT ?1, ?3, json_extract(j.value, '$.playerId'), json_extract(j.value, '$.visitId'),
      json_extract(j.value, '$.startChips'), json_extract(j.value, '$.committed'), json_extract(j.value, '$.returned'),
      json_extract(j.value, '$.endChips'), json_extract(j.value, '$.showdown')
    FROM json_each(?4) j
    WHERE ${mine} AND NOT EXISTS (SELECT 1 FROM results WHERE event_id = ?1)`)
    .bind(e.eventId, digest, e.instanceId, results));
  if (e.awards.length) {
    statements.push(db.prepare(`INSERT INTO awards(event_id, pot_no, player_id, chips)
      SELECT ?1, json_extract(j.value, '$.potNo'), json_extract(j.value, '$.playerId'), json_extract(j.value, '$.chips')
      FROM json_each(?3) j
      WHERE ${mine} AND NOT EXISTS (SELECT 1 FROM awards WHERE event_id = ?1)`)
      .bind(e.eventId, digest, JSON.stringify(e.awards)));
  }
  for (const x of e.exits) {
    statements.push(db.prepare(`UPDATE visits SET status = 'closed', exited_ms = ?3, end_chips = ?4, reserved_until_ms = NULL
      WHERE id = ?5 AND player_id = ?6 AND instance_id = ?7 AND exited_ms IS NULL AND ${mine}`)
      .bind(e.eventId, digest, x.exitedMs, x.endChips, x.visitId, x.playerId, e.instanceId));
  }
  return statements;
}

/**
 * Guarded, idempotent registration of the instance, players and visits a hand refers to (2F). Runs in the SAME
 * atomic batch, after the guard and before the hand insert. Every statement is keyed by its natural id, so
 * redelivery is a no-op. A new visit on a seat (or a new visit of the same player) closes the previous open
 * visit of that instance: the room only reports exits of players who took part in a hand, so someone who left
 * between hands would otherwise block the seat (one_occupant) forever. A visit that takes part in THIS hand is
 * never closed by that inference (Codex R3).
 */
export function registrationStatements(db: D1Like, e: SettledHandEvent, ctx: LedgerContext, legacy = false): D1PreparedLike[] {
  const out: D1PreparedLike[] = [];
  const i = ctx.instance;
  out.push(db.prepare(`INSERT INTO table_instances(id, room_code, pool, tier, capacity, opened_ms, closed_ms)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6, NULL WHERE NOT EXISTS (SELECT 1 FROM table_instances WHERE id = ?1)`)
    .bind(e.instanceId, i.roomCode, e.pool, i.tier, i.capacity, Math.min(i.openedMs, e.startedMs)));
  for (const p of ctx.players) {
    if (legacy) {
      // Decision 1A: a player CREATED from a legacy row is marked "Altbestand" (kind and name are guesses).
      // Written before the player row (deferred FK), so an already known player is never marked.
      out.push(db.prepare(`INSERT INTO legacy_players(player_id, first_event_id, marked_ms)
        SELECT ?1, ?2, ?3 WHERE NOT EXISTS (SELECT 1 FROM players WHERE id = ?1)
          AND NOT EXISTS (SELECT 1 FROM legacy_players WHERE player_id = ?1)`)
        .bind(p.id, e.eventId, e.startedMs));
    } else {
      // A real context confirms a player marked "Altbestand": correct kind and name, then lift the marker.
      out.push(db.prepare(`UPDATE players SET kind = ?2, display_name = ?3
        WHERE id = ?1 AND EXISTS (SELECT 1 FROM legacy_players WHERE player_id = ?1)`).bind(p.id, p.kind, p.name));
      out.push(db.prepare('DELETE FROM legacy_players WHERE player_id = ?1').bind(p.id));
    }
    // name_key is per id: guest names are not unique across tables (accounts reserve names later).
    out.push(db.prepare(`INSERT INTO players(id, kind, guest_id, display_name, name_key, created_ms, archived_ms)
      SELECT ?1, ?2, NULL, ?3, ?4, ?5, NULL WHERE NOT EXISTS (SELECT 1 FROM players WHERE id = ?1)`)
      .bind(p.id, p.kind, p.name, `id:${p.id}`, e.startedMs));
  }
  const participants = JSON.stringify(ctx.visits.map(v => v.id));
  for (const v of ctx.visits) {
    out.push(db.prepare(`UPDATE visits SET status = 'closed', exited_ms = max(joined_ms, ?3), reserved_until_ms = NULL
      WHERE instance_id = ?1 AND exited_ms IS NULL AND id <> ?2 AND (seat = ?4 OR player_id = ?5)
        AND id NOT IN (SELECT value FROM json_each(?6))
        AND NOT EXISTS (SELECT 1 FROM visits WHERE id = ?2)`)
      .bind(e.instanceId, v.id, e.startedMs, v.seat, v.playerId, participants));
    out.push(db.prepare(`INSERT INTO visits(id, instance_id, player_id, seat, status, joined_ms, start_chips, entry_bb)
      SELECT ?1, ?2, ?3, ?4, 'playing', ?5, ?6, ?7 WHERE NOT EXISTS (SELECT 1 FROM visits WHERE id = ?1)`)
      .bind(v.id, e.instanceId, v.playerId, v.seat, v.joinedMs, v.startChips, e.bigBlind));
  }
  return out;
}

/**
 * Operator-safe one-line diagnosis of a provider error (Codex R12). Only fixed texts and schema identifiers
 * survive; bound values, names and free provider text never reach logs, status or halts.
 */
export function diagnose(message: string): string {
  const guard = /ingest guard: (event stored|slot taken|seq|pool|player kind|participants|visit|chip chain)/.exec(message);
  if (guard) return `ingest guard: ${guard[1]}`;
  const known = /(invalid seat or pool|close visit before reseating|season overlap|invalid block|immutable)/i.exec(message);
  if (known) return `trigger: ${known[1]!.toLowerCase()}`;
  const c = /\b(UNIQUE|FOREIGN KEY|NOT NULL|CHECK) constraint failed(?::\s*((?:(?:hands|results|awards|visits|players|table_instances|seasons)\.[a-z_]+(?:,\s*)?)+))?/i
    .exec(message);
  if (c) return `constraint ${c[1]!.toUpperCase()}${c[2] ? ` ${c[2].replace(/\s+/g, '')}` : ''}`;
  if (/SQLITE_CONSTRAINT/i.test(message)) return 'constraint';
  if (/network|connection (lost|reset|refused)|fetch failed|socket/i.test(message)) return 'd1 unavailable: network';
  if (/time(d)? ?out|deadline/i.test(message)) return 'd1 unavailable: timeout';
  if (/overload|too many|rate limit|busy|locked/i.test(message)) return 'd1 unavailable: overloaded';
  if (/reset|restart|evict/i.test(message)) return 'd1 unavailable: reset';
  return 'd1 error (unclassified)';
}

// Deterministic failures: retrying the same batch can never succeed, so stop and ask for review.
const isConstraint = (message: string) =>
  /\b(constraint failed|foreign key|unique|not null)\b|SQLITE_CONSTRAINT|invalid seat|season overlap|invalid block|immutable|ingest guard/i.test(message);

interface VisitRow { id: string; player_id: string; seat: number; exited_ms: number | null }

/**
 * Apply one delivered event. Returns the outcome the room outbox records. Transient failures ('error') are
 * retried with backoff; deterministic failures (guard/constraint/trigger violations, invalid payload or
 * context) become 'review'. Never throws for bad input.
 */
export async function ingestHand(db: D1Like, delivery: { payload: string; digest: string; context?: string | null },
  opts: IngestOptions = {}): Promise<IngestOutcome> {
  const digest = sha256Hex(delivery.payload);
  if (digest !== delivery.digest) return { status: 'review', reason: 'digest does not match payload' };
  let event: SettledHandEvent;
  try {
    event = JSON.parse(delivery.payload) as SettledHandEvent;
  } catch {
    return { status: 'review', reason: 'payload is not JSON' };
  }
  const shape = eventShapeErrors(event);
  if (shape.length) return { status: 'review', reason: `invalid event shape: ${shape.join(', ')}` };
  const errors = validateEvent(event);
  if (errors.length) return { status: 'review', reason: `invalid event: ${errors.join(', ')}` };
  // undefined = direct caller (pre-2F tests): instance, players and visits must already exist.
  // null = row settled before 2F: legacy inference. Anything else must be a valid context for this event.
  let stored: LedgerContext | null = null;
  if (typeof delivery.context === 'string') {
    const checked = checkContext(delivery.context, event);
    if (!checked.ok) return { status: 'review', reason: `invalid context: ${checked.reason}` };
    stored = checked.context;
  } else if (delivery.context !== undefined && delivery.context !== null) {
    return { status: 'review', reason: 'invalid context: shape' };
  }

  const read = async () => (await db.prepare(READ_SQL).bind(event.eventId, event.instanceId, event.seq, event.handId).first<ReadRow>())!;
  try {
    const decided = classify(await read(), event, digest);
    if (decided) return decided;
    let ctx: LedgerContext | null = stored;
    if (delivery.context === null) {
      const known = (await db.prepare(`SELECT id, player_id, seat, exited_ms FROM visits
        WHERE instance_id = ?1 AND (exited_ms IS NULL OR id IN (SELECT value FROM json_each(?2)))`)
        .bind(event.instanceId, JSON.stringify(event.results.map(r => r.visitId))).all<VisitRow>()).results;
      ctx = legacyContext(event, known.map(v => ({ id: v.id, playerId: v.player_id, seat: v.seat, open: v.exited_ms === null })));
      if (!ctx) return { status: 'review', reason: 'legacy row: no free seat for a new visit' };
    }
    const legacy = delivery.context === null;
    const reg = ctx ? registrationStatements(db, event, ctx, legacy) : [];
    await db.batch([guardStatement(db, event, ctx, legacy), ...reg, ...handStatements(db, event, digest, opts.anchorMs)]);
    return { status: 'applied' };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (!isConstraint(message)) return { status: 'error', error: diagnose(message) };
    // The batch was rolled back as a whole. Someone may have won the race: classify against the current state.
    try {
      const again = classify(await read(), event, digest);
      if (again) return again;
    } catch (readErr) {
      return { status: 'error', error: diagnose(readErr instanceof Error ? readErr.message : String(readErr)) };
    }
    return { status: 'review', reason: diagnose(message) };
  }
}

/**
 * Translate RatingEngine effects into guarded statements for one atomic batch (run by the single rating-ledger
 * serializer). Every statement is keyed by its natural id, so replaying the same effects is a no-op.
 */
export function ratingEffectStatements(db: D1Like, effects: readonly RatingEffect[], anchorMs = SEASON_ANCHOR_MS): D1PreparedLike[] {
  const out: D1PreparedLike[] = [];
  const seasons = new Set<string>();
  const ensureSeason = (id: string) => {
    if (seasons.has(id)) return;
    seasons.add(id);
    const w = seasonByIndex(Number(id.slice(1)) - 1, anchorMs);
    out.push(seasonStatement(db, w.startMs, anchorMs)!);
  };
  const history = (h: Extract<RatingEffect, { history: unknown }>['history']) => {
    ensureSeason(h.season_id);
    out.push(db.prepare(`INSERT INTO rating_history(id, player_id, season_id, pool, kind, block_id, day_utc, before_milli, after_milli, at_ms)
      SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10 WHERE NOT EXISTS (SELECT 1 FROM rating_history WHERE id = ?1)`)
      .bind(h.id, h.player_id, h.season_id, h.pool, h.kind, h.block_id, h.day_utc, h.before_milli, h.after_milli, h.at_ms));
  };
  for (const fx of effects) {
    switch (fx.type) {
      case 'blockOpened': {
        const r = fx.row;
        ensureSeason(r.season_id);
        out.push(db.prepare(`INSERT INTO rating_blocks(id, player_id, season_id, pool, formula, initial_milli, k, reason, posted_ms)
          SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, NULL WHERE NOT EXISTS (SELECT 1 FROM rating_blocks WHERE id = ?1)`)
          .bind(r.id, r.player_id, r.season_id, r.pool, r.formula, r.initial_milli, r.k));
        break;
      }
      case 'memberAdded': {
        const r = fx.row;
        out.push(db.prepare(`INSERT INTO block_members(block_id, player_id, pool, event_id, ordinal, opponents_milli, self_milli)
          SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 WHERE NOT EXISTS (SELECT 1 FROM block_members WHERE event_id = ?4 AND player_id = ?2)`)
          .bind(r.block_id, r.player_id, r.pool, r.event_id, r.ordinal, r.opponents_milli, r.self_milli));
        break;
      }
      case 'blockPosted':
        out.push(db.prepare('UPDATE rating_blocks SET reason = ?2, posted_ms = ?3 WHERE id = ?1 AND posted_ms IS NULL')
          .bind(fx.blockId, fx.reason, fx.postedMs));
        history(fx.history);
        break;
      case 'decay':
      case 'reset':
        history(fx.history);
        break;
      case 'finalRank': {
        const r = fx.row;
        out.push(db.prepare(`INSERT INTO final_ranks(season_id, pool, player_id, rank_no, rating_milli)
          SELECT ?1, ?2, ?3, ?4, ?5 WHERE NOT EXISTS (SELECT 1 FROM final_ranks WHERE season_id = ?1 AND pool = ?2 AND player_id = ?3)`)
          .bind(r.season_id, r.pool, r.player_id, r.rank_no, r.rating_milli));
        break;
      }
      case 'badge': {
        const r = fx.row;
        out.push(db.prepare(`INSERT INTO season_badges(season_id, pool, player_id, item_id, awarded_ms)
          SELECT ?1, ?2, ?3, ?4, ?5 WHERE NOT EXISTS (SELECT 1 FROM season_badges WHERE season_id = ?1 AND player_id = ?3)`)
          .bind(r.season_id, r.pool, r.player_id, r.item_id, r.awarded_ms));
        out.push(db.prepare(`INSERT INTO entitlements(player_id, item_id, source, source_key, line_id, from_ms, until_ms, revoked_ms)
          SELECT ?1, ?2, 'season', ?3, NULL, ?4, NULL, NULL
          WHERE NOT EXISTS (SELECT 1 FROM entitlements WHERE player_id = ?1 AND item_id = ?2 AND source = 'season' AND source_key = ?3)`)
          .bind(r.player_id, r.item_id, r.season_id, r.awarded_ms));
        break;
      }
    }
  }
  return out;
}
