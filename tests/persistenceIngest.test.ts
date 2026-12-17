/**
 * Room outbox (node:sqlite as DO storage) -> D1 ingest (node:sqlite as D1 with atomic batches) end to end,
 * on the real migrations/room and migrations/global files. No bindings, no network.
 */
import { describe, expect, it } from 'vitest';
import { encodeEvent, type SettledHandEvent } from '../party/persistence/event';
import { ingestHand } from '../party/persistence/ingest';
import {
  backoffMs, drain, migrateRoom, nextDelivery, recordOutcome, settleHand, type OutboxDelivery, type SettleInput,
} from '../party/persistence/outbox';
import { seasonByIndex, SEASON_ANCHOR_MS } from '../party/rating/rating';
import { rows, sqliteD1, sqliteRoomStorage, type FakeD1 } from './support/sqlite';

const T = Date.UTC(2027, 0, 5, 20);
const INSTANCES = ['i1', 'i2'];

function global(): FakeD1 {
  const d1 = sqliteD1();
  d1.db.exec(`INSERT INTO players VALUES ('A','human','ga','Anna','anna',0,NULL),('B','human','gb','Ben','ben',0,NULL),
    ('C','ai',NULL,'Computer','computer',0,NULL)`);
  for (const i of INSTANCES) {
    d1.db.exec(`INSERT INTO table_instances VALUES ('${i}','${i.toUpperCase()}','ranked','basalt',6,0,NULL)`);
    d1.db.exec(`INSERT INTO visits(id,instance_id,player_id,seat,status,joined_ms,start_chips,entry_bb)
      VALUES ('${i}-a','${i}','A',0,'playing',0,1000,10),('${i}-b','${i}','B',1,'playing',0,1000,10)`);
  }
  return d1;
}

function room() {
  const s = sqliteRoomStorage();
  migrateRoom(s, T);
  return s;
}

/** Hand n of an instance: B wins A's 20-chip blind war; stacks carry over hand to hand. */
function hand(instanceId: string, n: number, over: Partial<SettleInput> = {}): SettleInput {
  const a = 1000 - 20 * (n - 1), b = 1000 + 20 * (n - 1);
  return {
    instanceId, handId: `h${n}`, pool: 'ranked', bigBlind: 10,
    startedMs: T + n * 60_000, settledMs: T + n * 60_000 + 30_000,
    results: [
      { playerId: 'A', visitId: `${instanceId}-a`, startChips: a, committed: 20, returned: 0, endChips: a - 20, showdown: true },
      { playerId: 'B', visitId: `${instanceId}-b`, startChips: b, committed: 20, returned: 0, endChips: b + 20, showdown: true },
    ],
    awards: [{ potNo: 0, playerId: 'B', chips: 40 }],
    stacks: { A: a - 20, B: b + 20 },
    ...over,
  };
}

const count = (d1: FakeD1, table: string) => rows<{ n: number }>(d1.db, `SELECT count(*) AS n FROM ${table}`)[0]!.n;
const counts = (d1: FakeD1) => ({ hands: count(d1, 'hands'), results: count(d1, 'results'), awards: count(d1, 'awards') });
const deliver = (d1: FakeD1) => (d: OutboxDelivery) => ingestHand(d1, d);
const outbox = (s: ReturnType<typeof room>) =>
  rows<{ seq: number; attempts: number; delivered_ms: number | null }>(s.db,
    'SELECT seq, attempts, delivered_ms FROM settlement_outbox ORDER BY instance_id, seq');

describe('D1 ingest', () => {
  it('applies a hand with results, awards, season and visit exit in one batch', async () => {
    const d1 = global();
    const s = room();
    settleHand(s, hand('i1', 1, {
      exits: [{ visitId: 'i1-a', playerId: 'A', exitedMs: T + 91_000, endChips: 980 }],
    }), T);
    expect(await ingestHand(d1, nextDelivery(s, T)!)).toEqual({ status: 'applied' });
    expect(d1.batches).toBe(1);
    expect(counts(d1)).toEqual({ hands: 1, results: 2, awards: 1 });
    expect(rows(d1.db, 'SELECT id FROM seasons')).toEqual([{ id: seasonByIndex(0).id }]);
    expect(rows(d1.db, "SELECT status, end_chips FROM visits WHERE id = 'i1-a'")).toEqual([{ status: 'closed', end_chips: 980 }]);
    expect(rows(d1.db, 'SELECT player_id, net_chips, won FROM hand_stats ORDER BY player_id'))
      .toEqual([{ player_id: 'A', net_chips: -20, won: 0 }, { player_id: 'B', net_chips: 20, won: 1 }]);
    expect(rows(d1.db, 'PRAGMA foreign_key_check')).toEqual([]);
  });

  it('failure before commit: batch rolls back completely, outbox backs off and redelivers', async () => {
    const d1 = global();
    const s = room();
    settleHand(s, hand('i1', 1), T);
    d1.failBatch = (_i, sql) => sql.includes('INSERT INTO awards');
    const first = await drain(s, T, deliver(d1));
    expect(first.outcomes).toEqual([{ eventId: 'i1:h1', status: 'error' }]);
    expect(counts(d1)).toEqual({ hands: 0, results: 0, awards: 0 });
    expect(count(d1, 'seasons')).toBe(0);
    expect(outbox(s)).toEqual([{ seq: 1, attempts: 1, delivered_ms: null }]);
    expect((await drain(s, T + backoffMs(1) - 1, deliver(d1))).sent).toBe(0);
    d1.failBatch = null;
    const second = await drain(s, T + backoffMs(1), deliver(d1));
    expect(second.outcomes).toEqual([{ eventId: 'i1:h1', status: 'applied' }]);
    expect(counts(d1)).toEqual({ hands: 1, results: 2, awards: 1 });
    expect(outbox(s)).toEqual([{ seq: 1, attempts: 2, delivered_ms: T + backoffMs(1) }]);
  });

  it('failure after commit: lost ack is retried and acknowledged via the identical digest, no double write', async () => {
    const d1 = global();
    const s = room();
    settleHand(s, hand('i1', 1), T);
    const lostAck = await drain(s, T, async d => {
      await ingestHand(d1, d); // committed on the global side ...
      throw new Error('connection reset before ack'); // ... but the room never hears about it
    });
    expect(lostAck.outcomes).toEqual([{ eventId: 'i1:h1', status: 'error' }]);
    expect(counts(d1)).toEqual({ hands: 1, results: 2, awards: 1 });
    expect(outbox(s)[0]!.delivered_ms).toBeNull();
    const batches = d1.batches;
    const retry = await drain(s, T + backoffMs(1), deliver(d1));
    expect(retry.outcomes).toEqual([{ eventId: 'i1:h1', status: 'duplicate' }]);
    expect(d1.batches).toBe(batches); // decided by the read, no write attempted
    expect(counts(d1)).toEqual({ hands: 1, results: 2, awards: 1 });
    expect(outbox(s)[0]!.delivered_ms).toBe(T + backoffMs(1));
  });

  it('duplicate delivery, sequential and concurrent, writes once and acks every copy', async () => {
    const d1 = global();
    const s = room();
    settleHand(s, hand('i1', 1), T);
    const d = nextDelivery(s, T)!;
    const both = await Promise.all([ingestHand(d1, d), ingestHand(d1, d)]);
    expect(both.map(o => o.status).sort()).toEqual(['applied', 'duplicate']);
    expect(await ingestHand(d1, d)).toEqual({ status: 'duplicate' });
    expect(counts(d1)).toEqual({ hands: 1, results: 2, awards: 1 });
  });

  it('same event id with a different digest goes to review and changes nothing', async () => {
    const d1 = global();
    const s = room();
    settleHand(s, hand('i1', 1), T);
    expect(await ingestHand(d1, nextDelivery(s, T)!)).toEqual({ status: 'applied' });
    const before = rows(d1.db, 'SELECT * FROM results ORDER BY player_id');
    // A rebuilt room settles the same hand id with other content (e.g. A won instead).
    const other = room();
    settleHand(other, hand('i1', 1, {
      results: hand('i1', 1).results.map(r => ({ ...r, endChips: r.playerId === 'A' ? 1020 : 980 })),
      awards: [{ potNo: 0, playerId: 'A', chips: 40 }], stacks: { A: 1020, B: 980 },
    }), T);
    const conflicting = nextDelivery(other, T)!;
    const outcome = await ingestHand(d1, conflicting);
    expect(outcome.status).toBe('review');
    expect(rows(d1.db, 'SELECT * FROM results ORDER BY player_id')).toEqual(before);
    recordOutcome(other, conflicting, outcome, T);
    expect(rows(other.db, 'SELECT reason FROM outbox_halts')).toEqual([{ reason: 'review' }]);
    expect(nextDelivery(other, T + 10 ** 9)).toBeNull();
    // A payload that does not hash to its digest is refused before any read.
    const tampered = { ...conflicting, payload: conflicting.payload.replace('"chips":40', '"chips":41') };
    expect(await ingestHand(d1, tampered)).toMatchObject({ status: 'review', reason: 'digest does not match payload' });
  });

  it('sequence gap reports the missing seq and writes nothing; the room rewinds when it still has it', async () => {
    const d1 = global();
    const s = room();
    for (const n of [1, 2, 3]) settleHand(s, hand('i1', n), T);
    // Out-of-order arrival on the global side: seq 2 before seq 1.
    const all = rows<{ payload: string }>(s.db, 'SELECT payload FROM settlement_outbox ORDER BY seq');
    const encoded = all.map(r => encodeEvent(JSON.parse(r.payload) as SettledHandEvent));
    expect(await ingestHand(d1, encoded[1]!)).toEqual({ status: 'gap', missingSeq: 1 });
    expect(counts(d1).hands).toBe(0);
    await drain(s, T, deliver(d1));
    expect(rows(d1.db, 'SELECT seq FROM hands ORDER BY seq')).toEqual([{ seq: 1 }, { seq: 2 }, { seq: 3 }]);
    // The shared DB is restored from a backup that lacks seq 2 and 3; the next hand (4) reports the gap and
    // the room resends 2, 3, 4 in order.
    d1.db.exec("DELETE FROM awards WHERE event_id IN ('i1:h2','i1:h3'); DELETE FROM results WHERE event_id IN ('i1:h2','i1:h3'); DELETE FROM hands WHERE seq > 1");
    settleHand(s, hand('i1', 4), T + 1);
    const sent: string[] = [];
    const r = await drain(s, T + 1, async d => { const o = await ingestHand(d1, d); sent.push(`${d.seq}:${o.status}`); return o; });
    expect(sent).toEqual(['4:gap', '2:applied', '3:applied', '4:applied']);
    expect(r.sent).toBe(4);
    expect(rows(d1.db, 'SELECT seq FROM hands ORDER BY seq').map(x => (x as { seq: number }).seq)).toEqual([1, 2, 3, 4]);
    // A gap the room cannot fill (outbox rows already pruned) halts the instance instead of looping.
    s.db.exec("DELETE FROM settlement_outbox WHERE seq < 4");
    d1.db.exec("DELETE FROM awards WHERE event_id IN ('i1:h3','i1:h4'); DELETE FROM results WHERE event_id IN ('i1:h3','i1:h4'); DELETE FROM hands WHERE seq >= 3");
    s.db.exec('UPDATE settlement_outbox SET delivered_ms = NULL');
    await drain(s, T + 2, deliver(d1));
    expect(rows(s.db, 'SELECT reason, detail FROM outbox_halts'))
      .toEqual([{ reason: 'gap', detail: 'global expects seq 3, room cannot resend it' }]);
  });

  it('delivers per instance strictly in seq order while instances interleave', async () => {
    const d1 = global();
    const s = room();
    for (const n of [1, 2, 3, 4]) for (const i of INSTANCES) settleHand(s, hand(i, n), T);
    let flaky = true;
    const order: string[] = [];
    const report = await drain(s, T, async d => {
      order.push(d.eventId);
      if (d.instanceId === 'i2' && d.seq === 2 && flaky) { flaky = false; throw new Error('timeout'); }
      return ingestHand(d1, d);
    }, 50);
    // i2 stalls at seq 2 (backing off) while i1 runs to the end; seq 3 of i2 never overtakes seq 2.
    expect(order.filter(e => e.startsWith('i2:'))).toEqual(['i2:h1', 'i2:h2']);
    expect(order.filter(e => e.startsWith('i1:'))).toEqual(['i1:h1', 'i1:h2', 'i1:h3', 'i1:h4']);
    expect(report.outcomes.filter(o => o.status === 'error')).toHaveLength(1);
    await drain(s, T + backoffMs(1), deliver(d1), 50);
    expect(rows(d1.db, 'SELECT instance_id, group_concat(seq) AS seqs FROM (SELECT * FROM hands ORDER BY seq) GROUP BY instance_id'))
      .toEqual([{ instance_id: 'i1', seqs: '1,2,3,4' }, { instance_id: 'i2', seqs: '1,2,3,4' }]);
    expect(outbox(s).every(r => r.delivered_ms !== null)).toBe(true);
  });

  it('season boundary: hands on both sides of the 30-day edge land in their own season windows', async () => {
    const d1 = global();
    const s = room();
    const edge = seasonByIndex(1).startMs;
    expect(edge).toBe(SEASON_ANCHOR_MS + 30 * 86_400_000);
    settleHand(s, hand('i1', 1, { startedMs: edge - 1, settledMs: edge + 20_000 }), T);
    settleHand(s, hand('i1', 2, { startedMs: edge + 30_000, settledMs: edge + 60_000 }), T);
    const r = await drain(s, T, deliver(d1));
    expect(r.outcomes.map(o => o.status)).toEqual(['applied', 'applied']);
    expect(rows(d1.db, 'SELECT id, start_ms FROM seasons ORDER BY start_ms'))
      .toEqual([{ id: seasonByIndex(0).id, start_ms: seasonByIndex(0).startMs }, { id: seasonByIndex(1).id, start_ms: edge }]);
    expect(rows(d1.db, "SELECT season_id, hands FROM season_stats WHERE player_id = 'B' ORDER BY season_id"))
      .toEqual([{ season_id: seasonByIndex(0).id, hands: 1 }, { season_id: seasonByIndex(1).id, hands: 1 }]);
    // Before the anchor no season row is created, the hand itself is still stored.
    const pre = global();
    const early = room();
    settleHand(early, hand('i1', 1, { startedMs: SEASON_ANCHOR_MS - 60_000, settledMs: SEASON_ANCHOR_MS - 30_000 }), T);
    expect(await ingestHand(pre, nextDelivery(early, T)!)).toEqual({ status: 'applied' });
    expect(count(pre, 'seasons')).toBe(0);
  });

  it('deterministic rejections go to review: AI seat in ranked, unknown visit', async () => {
    const d1 = global();
    d1.db.exec(`INSERT INTO table_instances VALUES ('i3','I3','practice','basalt',6,0,NULL)`);
    d1.db.exec(`INSERT INTO visits(id,instance_id,player_id,seat,status,joined_ms,start_chips,entry_bb)
      VALUES ('i3-c','i3','C',2,'playing',0,1000,10)`);
    const s = room();
    const aiInRanked = hand('i1', 1, {
      results: hand('i1', 1).results.map(r => (r.playerId === 'A' ? { ...r, playerId: 'C', visitId: 'i3-c' } : r)),
    });
    settleHand(s, aiInRanked, T);
    expect(await ingestHand(d1, nextDelivery(s, T)!)).toMatchObject({ status: 'review', reason: expect.stringMatching(/participants/) });
    const t = room();
    settleHand(t, hand('i2', 1, { results: hand('i2', 1).results.map(r => ({ ...r, visitId: `ghost-${r.playerId}` })) }), T);
    // Without registration context (direct caller) an unknown visit is a deterministic FK failure. The 2F transport
    // always sends a context and registers the visit first (tests/outboxTransport.test.ts).
    const { context: _ctx, ...bare } = nextDelivery(t, T)!;
    expect(await ingestHand(d1, bare)).toMatchObject({ status: 'review', reason: expect.stringMatching(/FOREIGN KEY/i) });
    expect(counts(d1)).toEqual({ hands: 0, results: 0, awards: 0 });
  });
});
