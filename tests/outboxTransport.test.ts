/**
 * Schritt 2F: outbox transport end to end. Real competitive room (party/pokerTable.ts) on node:sqlite room storage,
 * real room + global migrations, a node:sqlite stand-in for D1 with atomic batches and outage injection, and the
 * same runTransport/ledgerSender the Worker alarm uses. No network, no Cloudflare bindings.
 */
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeEvent, eventIdFor, type SettledHandEvent } from '../party/persistence/event';
import { ingestHand } from '../party/persistence/ingest';
import { ROOM_MIGRATIONS } from '../party/persistence/roomMigrations';
import {
  BACKOFF_CAP_MS, OUTBOX_LIMIT, migrateRoom, nextDelivery, outboxStatus, settleHand, type OutboxDelivery, type SettleInput,
} from '../party/persistence/outbox';
import { ledgerSender, pruneForCapacity, runTransport } from '../party/persistence/transport';
import { sha256Hex } from '../party/persistence/digest';
import { competitiveHarness } from './support/competitiveHarness';
import { migrationFiles, rows, sqliteD1, sqliteRoomStorage, type FakeD1 } from './support/sqlite';

type Room = ReturnType<typeof sqliteRoomStorage>;
const n = (db: DatabaseSync, sql: string) => rows<{ n: number }>(db, sql)[0]!.n;

/** Every ledger invariant that must hold after any sequence of failures. */
function assertLedger(d1: FakeD1, room: Room) {
  expect(rows(d1.db, 'PRAGMA foreign_key_check')).toEqual([]);
  // Per hand: chips into the pot = chips paid out + rake, and net change of all players = -rake.
  expect(rows(d1.db, 'SELECT event_id FROM hand_conservation WHERE in_pot <> paid + rake OR net <> -rake')).toEqual([]);
  // Exactly the acknowledged room events, each once, with the room's digest and contiguous seq per instance.
  const acked = rows<{ event_id: string; payload: string; seq: number }>(room.db,
    'SELECT event_id, payload, seq FROM settlement_outbox WHERE delivered_ms IS NOT NULL ORDER BY seq');
  const stored = new Map(rows<{ event_id: string; digest: string }>(d1.db, 'SELECT event_id, digest FROM hands').map(r => [r.event_id, r.digest]));
  for (const a of acked) expect(stored.get(a.event_id)).toBe(sha256Hex(a.payload));
  const seqs = rows<{ seq: number }>(d1.db, 'SELECT seq FROM hands ORDER BY seq').map(r => r.seq);
  expect(seqs).toEqual(seqs.map((_, i) => i + 1));
  // Room ledger and global ledger agree on every player's end stack of the last hand they played.
  const roomEnds = rows<{ stacks: string; seq: number }>(room.db, 'SELECT stacks, seq FROM room_settlements ORDER BY seq');
  const last = new Map<string, number>();
  for (const r of roomEnds) for (const [p, c] of Object.entries(JSON.parse(r.stacks) as Record<string, number>)) last.set(p, c);
  const globalEnds = rows<{ player_id: string; end_chips: number }>(d1.db, `SELECT r.player_id, r.end_chips FROM results r
    JOIN hands h USING(event_id) WHERE h.seq = (SELECT max(h2.seq) FROM results r2 JOIN hands h2 USING(event_id) WHERE r2.player_id = r.player_id)`);
  if (stored.size === roomEnds.length) for (const g of globalEnds) expect(last.get(g.player_id)).toBe(g.end_chips);
}

describe('2F transport with a real competitive room', { timeout: 120_000 }, () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  async function setup(seed = 11) {
    const room = sqliteRoomStorage();
    const d1 = sqliteD1();
    const logs: Array<Record<string, unknown>> = [];
    let wakes = 0;
    const h = competitiveHarness({ storage: room, seed, onSettled: () => { wakes += 1; } });
    const send = ledgerSender(d1, 'COMP-BASALT-TR4NS', l => logs.push(l));
    const alarm = async () => {
      // An alarm run, repeated while it asks to run again immediately (what setAlarm(now + 250) does).
      for (let i = 0; i < 400; i++) {
        const r = await runTransport(room, Date.now(), send);
        h.table.outboxDrained();
        if (r.nextAlarmMs === null || r.nextAlarmMs > Date.now() + 250) return r;
        await vi.advanceTimersByTimeAsync(250);
      }
      throw new Error('transport did not settle');
    };
    await h.connect('a');
    await h.join('a', 'Alba');
    return { room, d1, h, send, alarm, logs, wakes: () => wakes };
  }

  it('delivers every settled hand once, registers instance/players/visits and keeps chips conserved', async () => {
    const t = await setup();
    await t.h.playHands(40, 'a', async () => { if (Math.random() < 0.3) await t.alarm(); });
    await t.alarm();
    const settled = n(t.room.db, 'SELECT count(*) AS n FROM room_settlements');
    expect(settled).toBeGreaterThanOrEqual(39);
    expect(t.wakes()).toBe(settled);
    expect(n(t.d1.db, 'SELECT count(*) AS n FROM hands')).toBe(settled);
    expect(n(t.room.db, 'SELECT count(*) AS n FROM settlement_outbox WHERE delivered_ms IS NULL')).toBe(0);
    expect(rows(t.d1.db, 'SELECT id, room_code, pool, tier, capacity FROM table_instances'))
      .toEqual([{ id: 'COMP-BASALT-TR4NS', room_code: 'COMP-BASALT-TR4NS', pool: 'practice', tier: 'basalt', capacity: 6 }]);
    const kinds = rows<{ kind: string; n: number }>(t.d1.db, 'SELECT kind, count(*) AS n FROM players GROUP BY kind ORDER BY kind');
    expect(kinds.find(k => k.kind === 'human')?.n).toBe(1);
    expect(kinds.find(k => k.kind === 'ai')?.n).toBeGreaterThan(0);
    expect(n(t.d1.db, "SELECT count(*) AS n FROM players WHERE display_name = 'Alba'")).toBe(1);
    // At most one open visit per seat and per player (the unique indexes would have refused otherwise).
    expect(n(t.d1.db, 'SELECT count(*) AS n FROM visits WHERE exited_ms IS NULL')).toBeLessThanOrEqual(6);
    expect(t.logs).toEqual([]);
    assertLedger(t.d1, t.room);
  });

  it('survives a six-hour ledger outage: the table keeps playing, retries back off to 5 min, late sync in order', async () => {
    const t = await setup(23);
    t.d1.down = true;
    const outageStart = Date.now();
    await t.h.playHands(12, 'a', async () => { await runTransport(t.room, Date.now(), t.send); });
    t.h.table.dispose(); // the rest of the outage only exercises the transport clock
    // Six hours of alarms during the outage.
    let alarms = 0;
    while (Date.now() - outageStart < 6 * 3_600_000) {
      const r = await runTransport(t.room, Date.now(), t.send);
      alarms += 1;
      await vi.advanceTimersByTimeAsync(Math.max(250, (r.nextAlarmMs ?? Date.now() + 60_000) - Date.now()));
    }
    const pending = n(t.room.db, 'SELECT count(*) AS n FROM settlement_outbox WHERE delivered_ms IS NULL');
    expect(pending).toBeGreaterThanOrEqual(11);
    expect(n(t.d1.db, 'SELECT count(*) AS n FROM hands')).toBe(0);
    // Backoff is capped: about one attempt per 5 min, not a hot loop.
    expect(alarms).toBeLessThan((6 * 3_600_000) / BACKOFF_CAP_MS + 40);
    const status = outboxStatus(t.room, Date.now());
    expect(status.lastError?.error).toMatch(/^d1 unavailable: network$/); // neutral diagnosis, never provider text (Codex R12)
    expect(status.lastError?.error).not.toMatch(/Network connection lost/);
    expect(status.oldestPendingAgeMs).toBeGreaterThan(6 * 3_600_000 - 60_000);
    expect(t.logs.length).toBeGreaterThan(0);
    expect(JSON.stringify(t.logs)).not.toContain('"results"'); // never the payload
    t.d1.down = false;
    await vi.advanceTimersByTimeAsync(BACKOFF_CAP_MS);
    await t.alarm();
    expect(n(t.d1.db, 'SELECT count(*) AS n FROM hands')).toBe(n(t.room.db, 'SELECT count(*) AS n FROM room_settlements'));
    assertLedger(t.d1, t.room);
  });

  it('a lost acknowledgement or a concurrent second drain never books a hand twice', async () => {
    const t = await setup(5);
    await t.h.playHands(3, 'a');
    // Commit in D1, then the connection drops before the room hears back.
    let drop = true;
    const flaky = async (d: OutboxDelivery) => {
      const o = await t.send(d);
      if (drop) { drop = false; throw new Error('socket closed after commit'); }
      return o;
    };
    await runTransport(t.room, Date.now(), flaky, 1);
    expect(n(t.d1.db, 'SELECT count(*) AS n FROM hands')).toBe(1);
    expect(n(t.room.db, 'SELECT count(*) AS n FROM settlement_outbox WHERE delivered_ms IS NOT NULL')).toBe(0);
    await vi.advanceTimersByTimeAsync(2_000);
    // Two overlapping drains (e.g. alarm retry while the previous run is still awaiting D1).
    await Promise.all([runTransport(t.room, Date.now(), t.send), runTransport(t.room, Date.now(), t.send)]);
    await t.alarm();
    expect(n(t.d1.db, 'SELECT count(*) AS n FROM hands')).toBe(n(t.room.db, 'SELECT count(*) AS n FROM room_settlements'));
    expect(n(t.d1.db, 'SELECT count(*) AS n FROM results')).toBe(n(t.d1.db, 'SELECT count(*) AS n FROM (SELECT DISTINCT event_id, player_id FROM results)'));
    assertLedger(t.d1, t.room);
  });

  it('restart: a new room object on the same storage continues seq, delivers the backlog and registers new visits', async () => {
    const t = await setup(7);
    t.d1.down = true;
    await t.h.playHands(4, 'a');
    t.h.table.dispose();
    // Process lost. Same Durable Object storage, fresh object, migrations are idempotent.
    const h2 = competitiveHarness({ storage: t.room, seed: 8 });
    await h2.connect('b');
    await h2.join('b', 'Bea');
    await h2.playHands(4, 'b');
    t.d1.down = false;
    for (let i = 0; i < 400 && nextDelivery(t.room, Date.now()); i++) {
      await runTransport(t.room, Date.now(), t.send);
      await vi.advanceTimersByTimeAsync(1_000);
    }
    expect(n(t.room.db, 'SELECT count(*) AS n FROM room_settlements')).toBeGreaterThanOrEqual(6);
    expect(n(t.d1.db, 'SELECT count(*) AS n FROM hands')).toBe(n(t.room.db, 'SELECT count(*) AS n FROM room_settlements'));
    expect(n(t.d1.db, "SELECT count(*) AS n FROM players WHERE display_name IN ('Alba','Bea')")).toBe(2);
    assertLedger(t.d1, t.room);
    h2.table.dispose();
  });

  it('full outbox: halts before blinds, never deletes unacknowledged rows, resumes once the transport made room', async () => {
    const t = await setup(9);
    t.h.table.dispose();
    const room = sqliteRoomStorage();
    migrateRoom(room, Date.now());
    room.sql.exec(`WITH RECURSIVE k(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM k WHERE i < ?)
      INSERT INTO settlement_outbox(event_id,instance_id,hand_id,seq,schema_version,payload,created_ms,attempts,retry_ms,delivered_ms)
      SELECT 'old:'||i,'old','h'||i,i,1,'{}',0,0,0,NULL FROM k`, OUTBOX_LIMIT);
    const h = competitiveHarness({ storage: room, seed: 9 });
    await h.connect('a');
    await h.join('a', 'Alba');
    await h.tick(3_000);
    expect(h.state('a')).toMatchObject({ isPaused: true, settlementError: 'outbox_full' });
    // Nothing acknowledged yet: capacity pruning and the drained hook change nothing.
    expect(pruneForCapacity(room)).toBe(0);
    expect(h.table.outboxDrained()).toBe(false);
    expect(n(room.db, 'SELECT count(*) AS n FROM settlement_outbox WHERE delivered_ms IS NULL')).toBe(OUTBOX_LIMIT);
    // The ledger acknowledges the old rows (here: marked delivered directly), the transport prunes and the table deals.
    room.sql.exec('UPDATE settlement_outbox SET delivered_ms = ? WHERE seq <= 600', Date.now());
    await runTransport(room, Date.now());
    expect(n(room.db, 'SELECT count(*) AS n FROM settlement_outbox WHERE delivered_ms IS NULL')).toBe(OUTBOX_LIMIT - 600);
    expect(h.table.outboxDrained()).toBe(true);
    await h.playHands(2, 'a');
    expect(h.state('a').settlementError).toBeUndefined();
    expect(n(room.db, 'SELECT count(*) AS n FROM room_settlements')).toBe(1);
    h.table.dispose();
  });

  it('chaos: 150 hands under random outages, mid-batch failures and lost acks end in one consistent ledger', async () => {
    const t = await setup(31);
    let x = 7;
    const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
    const chaotic = async (d: OutboxDelivery) => {
      t.d1.down = rnd() < 0.2;
      t.d1.failBatch = rnd() < 0.15 ? (i) => i === 2 : null;
      const o = await t.send(d);
      if (rnd() < 0.1) throw new Error('ack lost');
      return o;
    };
    await t.h.playHands(150, 'a', async () => { if (rnd() < 0.4) await runTransport(t.room, Date.now(), chaotic); });
    t.h.table.dispose();
    t.d1.down = false;
    t.d1.failBatch = null;
    for (let i = 0; i < 2000 && nextDelivery(t.room, Date.now() + BACKOFF_CAP_MS); i++) {
      await vi.advanceTimersByTimeAsync(BACKOFF_CAP_MS);
      await runTransport(t.room, Date.now(), t.send);
    }
    expect(n(t.room.db, 'SELECT count(*) AS n FROM room_settlements')).toBeGreaterThanOrEqual(149);
    expect(n(t.d1.db, 'SELECT count(*) AS n FROM hands')).toBe(n(t.room.db, 'SELECT count(*) AS n FROM room_settlements'));
    expect(outboxStatus(t.room, Date.now()).halted).toEqual([]);
    assertLedger(t.d1, t.room);
  });

  it('a storage_error halt is never lifted by the transport', async () => {
    const t = await setup(3);
    t.room.transactionSync = () => { throw new Error('disk'); };
    for (let i = 0; i < 600 && t.h.state('a').settlementError !== 'storage_error'; i++) await t.h.play(100, 'a');
    expect(t.h.state('a').settlementError).toBe('storage_error');
    expect(t.h.table.outboxDrained()).toBe(false);
    expect(t.h.state('a').settlementError).toBe('storage_error');
  });
});

describe('2F ledger outcomes and logging', () => {
  const T = Date.UTC(2027, 0, 5, 20);
  const base = (n: number, over: Partial<SettleInput> = {}): SettleInput => ({
    instanceId: 'COMP-BASALT-X', handId: `h${n}`, pool: 'practice', bigBlind: 10, startedMs: T + n * 60_000, settledMs: T + n * 60_000 + 1,
    results: [
      { playerId: 'p1', visitId: 'v1', startChips: 1000, committed: 10, returned: 0, endChips: 990, showdown: false },
      { playerId: 'p2', visitId: 'v2', startChips: 1000, committed: 10, returned: 0, endChips: 1010, showdown: false },
    ],
    awards: [{ potNo: 0, playerId: 'p2', chips: 20 }], stacks: { p1: 990, p2: 1010 }, ...over,
  });

  it('a different payload for an already stored hand halts the instance for review and logs it once', async () => {
    const room = sqliteRoomStorage();
    migrateRoom(room, T);
    const d1 = sqliteD1();
    const logs: Array<Record<string, unknown>> = [];
    const send = ledgerSender(d1, 'COMP-BASALT-X', l => logs.push(l));
    settleHand(room, base(1), T);
    await runTransport(room, T, send);
    // Simulate a second room (or a restored backup) that settled the same hand differently.
    const other = sqliteRoomStorage();
    migrateRoom(other, T);
    settleHand(other, base(1, { bigBlind: 20 }), T);
    await runTransport(other, T, send);
    expect(outboxStatus(other, T).halted).toEqual([expect.objectContaining({ reason: 'review' })]);
    expect(logs).toEqual([expect.objectContaining({ evt: 'outbox_delivery', status: 'review', seq: 1, attempt: 1 })]);
    // Halted rows are retried only after an operator resumes; the alarm stops asking.
    expect((await runTransport(other, T + 10_000, send)).nextAlarmMs).toBeNull();
  });

  it('nonzero rake (test adapter only) reaches the ledger and stays conserved', async () => {
    const room = sqliteRoomStorage();
    migrateRoom(room, T);
    const d1 = sqliteD1();
    settleHand(room, base(1, { rake: 2, awards: [{ potNo: 0, playerId: 'p2', chips: 18 }], stacks: { p1: 990, p2: 1008 },
      results: [base(1).results[0]!, { ...base(1).results[1]!, endChips: 1008 }] }), T);
    await runTransport(room, T, ledgerSender(d1, 'x', () => {}));
    expect(rows(d1.db, 'SELECT rake, in_pot, paid, net FROM hand_conservation')).toEqual([{ rake: 2, in_pot: 20, paid: 18, net: -2 }]);
  });
});

describe('2F migrations on existing data', () => {
  const T = Date.UTC(2026, 11, 17, 12);
  /** A hand as the 2C/2D code wrote it: no rake field, settled under migrations 0001 + 0002 only. */
  function legacyEvent(seq: number): SettledHandEvent {
    return {
      v: 1, eventId: eventIdFor('COMP-BASALT-OLD', `h${seq}`), instanceId: 'COMP-BASALT-OLD', handId: `h${seq}`, pool: 'practice', seq,
      bigBlind: 10, startedMs: T + seq * 60_000, settledMs: T + seq * 60_000 + 5,
      results: [
        { playerId: 'p1', visitId: 'v1', startChips: 1000 - (seq - 1) * 10, committed: 10, returned: 0, endChips: 1000 - seq * 10, showdown: true },
        { playerId: 'p2', visitId: 'v2', startChips: 1000 + (seq - 1) * 10, committed: 10, returned: 0, endChips: 1000 + seq * 10, showdown: true },
      ],
      awards: [{ potNo: 0, playerId: 'p2', chips: 20 }], exits: [],
    };
  }

  it('room 0003 + 0004 on a 2C/2D room: bytes, digests and order unchanged, rows deliverable, replay is a duplicate', async () => {
    const room = sqliteRoomStorage();
    migrateRoom(room, T, ROOM_MIGRATIONS.slice(0, 2));
    const payloads: string[] = [];
    for (let seq = 1; seq <= 3; seq++) {
      const { payload } = encodeEvent(legacyEvent(seq));
      payloads.push(payload);
      room.sql.exec(`INSERT INTO room_settlements VALUES (?, ?, ?, ?, ?, ?, ?)`, 'COMP-BASALT-OLD', `h${seq}`, seq,
        legacyEvent(seq).eventId, sha256Hex(payload), T, '{}');
      room.sql.exec(`INSERT INTO settlement_outbox VALUES (?, ?, ?, ?, 1, ?, ?, 0, ?, ?)`, legacyEvent(seq).eventId,
        'COMP-BASALT-OLD', `h${seq}`, seq, payload, T, T, seq === 1 ? T : null);
    }
    const before = rows(room.db, 'SELECT * FROM settlement_outbox ORDER BY seq');
    const settlementsBefore = rows(room.db, 'SELECT * FROM room_settlements ORDER BY seq');
    expect(migrateRoom(room, T + 1)).toEqual(['0003_rake.sql', '0004_transport.sql']);
    expect(rows(room.db, 'SELECT event_id, instance_id, hand_id, seq, schema_version, payload, created_ms, attempts, retry_ms, delivered_ms FROM settlement_outbox ORDER BY seq'))
      .toEqual(before);
    expect(rows(room.db, 'SELECT context, last_error FROM settlement_outbox')).toEqual(before.map(() => ({ context: null, last_error: null })));
    expect(rows(room.db, 'SELECT instance_id, hand_id, seq, event_id, digest, settled_ms, stacks FROM room_settlements ORDER BY seq'))
      .toEqual(settlementsBefore);
    expect(rows(room.db, 'SELECT rake FROM room_settlements')).toEqual([{ rake: 0 }, { rake: 0 }, { rake: 0 }]);
    // Replaying a legacy hand through the new code keeps the old digest.
    const old = legacyEvent(2);
    const replay = settleHand(room, { ...old, rake: 0, stacks: {} }, T + 2);
    expect(replay).toMatchObject({ created: false, seq: 2, digest: sha256Hex(payloads[1]!) });
    // Pending legacy rows (no context) are delivered with a context derived from the event.
    const d1 = sqliteD1();
    d1.db.exec(`INSERT INTO table_instances VALUES ('COMP-BASALT-OLD','COMP-BASALT-OLD','practice','basalt',6,0,NULL)`);
    d1.db.exec(`INSERT INTO players VALUES ('p1','human',NULL,'p1','id:p1',0,NULL),('p2','human',NULL,'p2','id:p2',0,NULL)`);
    d1.db.exec(`INSERT INTO visits(id,instance_id,player_id,seat,status,joined_ms,start_chips,entry_bb)
      VALUES ('v1','COMP-BASALT-OLD','p1',0,'playing',0,1000,10),('v2','COMP-BASALT-OLD','p2',1,'playing',0,1000,10)`);
    d1.db.exec(`INSERT INTO hands(event_id,instance_id,hand_id,pool,seq,bb,started_ms,settled_ms,digest)
      VALUES ('${legacyEvent(1).eventId}','COMP-BASALT-OLD','h1','practice',1,10,${legacyEvent(1).startedMs},${legacyEvent(1).settledMs},'${sha256Hex(payloads[0]!)}')`);
    const run = await runTransport(room, T + 3, ledgerSender(d1, 'COMP-BASALT-OLD', () => {}));
    expect(run.sent).toBe(2);
    expect(rows(d1.db, 'SELECT seq, rake FROM hands ORDER BY seq')).toEqual([{ seq: 1, rake: 0 }, { seq: 2, rake: 0 }, { seq: 3, rake: 0 }]);
    expect(rows(d1.db, 'SELECT event_id FROM hand_conservation WHERE in_pot <> paid + rake')).toEqual([]);
  });

  it('legacy rows into an empty ledger: instance, players and visits are derived from the event', async () => {
    const room = sqliteRoomStorage();
    migrateRoom(room, T);
    for (let seq = 1; seq <= 2; seq++) {
      const e = legacyEvent(seq);
      settleHand(room, { ...e, stacks: {} }, T);
    }
    room.sql.exec('UPDATE settlement_outbox SET context = NULL');
    const d1 = sqliteD1();
    await runTransport(room, T, ledgerSender(d1, 'x', () => {}));
    expect(n(d1.db, 'SELECT count(*) AS n FROM hands')).toBe(2);
    expect(rows(d1.db, 'SELECT id, seat FROM visits ORDER BY id')).toEqual([{ id: 'v1', seat: 0 }, { id: 'v2', seat: 1 }]);
  });

  it('global 0004 on a ledger with hands: rake defaults to 0, the conservation view covers old rows', () => {
    const db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON');
    const files = migrationFiles('global');
    for (const m of files.slice(0, 3)) db.exec('BEGIN;\n' + m.sql + '\nCOMMIT;');
    db.exec(`INSERT INTO table_instances VALUES ('i','I','practice','basalt',6,0,NULL);
      INSERT INTO players VALUES ('a','human',NULL,'A','a',0,NULL);
      INSERT INTO visits(id,instance_id,player_id,seat,status,joined_ms,start_chips,entry_bb) VALUES ('v','i','a',0,'playing',0,100,10);
      INSERT INTO hands VALUES ('e','i','h','practice',1,10,1,2,'d');
      INSERT INTO results VALUES ('e','i','a','v',100,10,10,100,0);`);
    db.exec('BEGIN;\n' + files[3]!.sql + '\nCOMMIT;');
    expect(rows(db, 'SELECT rake FROM hands')).toEqual([{ rake: 0 }]);
    expect(rows(db, 'SELECT in_pot, paid, net FROM hand_conservation')).toEqual([{ in_pot: 0, paid: 0, net: 0 }]);
  });

  it('direct ingest without a context still requires registered rows (pre-2F contract)', async () => {
    const room = sqliteRoomStorage();
    migrateRoom(room, T);
    settleHand(room, { ...legacyEvent(1), stacks: {} }, T);
    const { context: _c, ...bare } = nextDelivery(room, T)!;
    expect(await ingestHand(sqliteD1(), bare)).toMatchObject({ status: 'review' });
  });
});
