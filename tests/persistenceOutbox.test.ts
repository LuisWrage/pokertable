import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { canonicalJson, sha256Hex } from '../party/persistence/digest';
import { ROOM_MIGRATIONS } from '../party/persistence/roomMigrations';
import {
  OUTBOX_LIMIT, maintainOutbox, RETENTION_MS, backoffMs, migrateRoom, nextDelivery, nextWakeMs, recordOutcome, resumeInstance, settleHand, drain,
  type SettleInput,
} from '../party/persistence/outbox';
import { migrationFiles, rows, sqliteRoomStorage } from './support/sqlite';

const T = Date.UTC(2027, 0, 5, 20);

export function settleInput(instanceId: string, handNo: number, over: Partial<SettleInput> = {}): SettleInput {
  return {
    instanceId, handId: `h${handNo}`, pool: 'ranked', bigBlind: 10, startedMs: T + handNo * 60_000,
    settledMs: T + handNo * 60_000 + 30_000,
    results: [
      { playerId: 'A', visitId: 'va', startChips: 1000, committed: 20, returned: 0, endChips: 980, showdown: false },
      { playerId: 'B', visitId: 'vb', startChips: 1000, committed: 20, returned: 0, endChips: 1020, showdown: false },
    ],
    awards: [{ potNo: 0, playerId: 'B', chips: 40 }],
    stacks: { A: 980, B: 1020 },
    ...over,
  };
}

function room() {
  const s = sqliteRoomStorage();
  migrateRoom(s, T);
  return s;
}

describe('digest', () => {
  it('matches node:crypto SHA-256 on block boundaries and UTF-8', () => {
    for (const text of ['', 'abc', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'a'.repeat(1000), 'Käse – 🍅 Tomate']) {
      expect(sha256Hex(text)).toBe(createHash('sha256').update(text, 'utf8').digest('hex'));
    }
  });
  it('canonicalises key order and refuses non-integers', () => {
    expect(canonicalJson({ b: 1, a: [true, null, 'x'], c: undefined })).toBe('{"a":[true,null,"x"],"b":1}');
    expect(canonicalJson({ a: 1, b: 2 })).toBe(canonicalJson({ b: 2, a: 1 }));
    expect(() => canonicalJson({ x: 0.5 })).toThrow(/non-integer/);
  });
});

describe('room migrations', () => {
  it('embedded copy equals migrations/room/*.sql', () => {
    expect(ROOM_MIGRATIONS).toEqual(migrationFiles('room'));
  });
  it('applies once with its own version table', () => {
    const s = sqliteRoomStorage();
    expect(migrateRoom(s, T)).toEqual(['0001_outbox.sql', '0002_settlement.sql', '0003_rake.sql', '0004_transport.sql']);
    expect(migrateRoom(s, T + 1)).toEqual([]);
    expect(rows(s.db, 'SELECT name, applied_ms FROM room_schema_migrations ORDER BY name'))
      .toEqual([{ name: '0001_outbox.sql', applied_ms: T }, { name: '0002_settlement.sql', applied_ms: T }, { name: '0003_rake.sql', applied_ms: T }, { name: '0004_transport.sql', applied_ms: T }]);
  });
});

describe('settlement + outbox', () => {
  it('accepts a legacy zero-rake replay at capacity and rejects a new hand atomically', () => {
    const s = room();
    const a = settleHand(s, settleInput('i1', 1), T);
    expect(JSON.parse(nextDelivery(s, T)!.payload)).not.toHaveProperty('rake');
    s.sql.exec(`WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i < ?)
      INSERT INTO settlement_outbox(event_id,instance_id,hand_id,seq,schema_version,payload,created_ms,attempts,retry_ms,delivered_ms) SELECT 't:'||i,'t','h'||i,i,1,'{}',0,0,0,NULL FROM n`, OUTBOX_LIMIT - 1);
    expect(settleHand(s, settleInput('i1', 1, { rake: 0 }), T)).toEqual({ ...a, created: false });
    expect(() => settleHand(s, settleInput('i1', 2), T)).toThrow(/outbox full/);
    expect(rows(s.db, 'SELECT seq FROM room_settlements')).toEqual([{ seq: 1 }]);
  });

  it.each([-1, 0.5, 1])('rejects invalid or unbalanced rake %s', rake => {
    const s = room();
    expect(() => settleHand(s, settleInput('i1', 1, { rake }), T)).toThrow(/rake/);
    expect(nextDelivery(s, T)).toBeNull();
  });

  it('writes settlement and outbox atomically with per-instance seq and a stable digest', () => {
    const s = room();
    const a = settleHand(s, settleInput('i1', 1), T);
    const b = settleHand(s, settleInput('i1', 2), T);
    const c = settleHand(s, settleInput('i2', 1), T);
    expect([a.seq, b.seq, c.seq]).toEqual([1, 2, 1]);
    expect(a.eventId).toBe('i1:h1');
    const [row] = rows<{ payload: string }>(s.db, "SELECT payload FROM settlement_outbox WHERE event_id = 'i1:h1'");
    expect(sha256Hex(row!.payload)).toBe(a.digest);
    expect(rows(s.db, "SELECT digest, stacks FROM room_settlements WHERE event_id = 'i1:h1'"))
      .toEqual([{ digest: a.digest, stacks: '{"A":980,"B":1020}' }]);
    // same hand again: idempotent; different content: refused
    expect(settleHand(s, settleInput('i1', 1), T + 5)).toEqual({ ...a, created: false });
    expect(() => settleHand(s, settleInput('i1', 1, { bigBlind: 20 }), T)).toThrow(/different content/);
  });

  it('rolls back the settlement when the enqueue fails (failure before commit)', () => {
    const s = room();
    // Corrupt state: an outbox row already occupies seq 1 of i1 without a settlement.
    s.sql.exec("INSERT INTO settlement_outbox(event_id,instance_id,hand_id,seq,schema_version,payload,created_ms,attempts,retry_ms,delivered_ms) VALUES ('x','i1','other',1,1,'{}',0,0,0,NULL)");
    expect(() => settleHand(s, settleInput('i1', 1), T)).toThrow(/UNIQUE/);
    expect(rows(s.db, 'SELECT * FROM room_settlements')).toEqual([]);
    // invalid conservation never reaches storage either
    expect(() => settleHand(s, settleInput('i3', 1, { awards: [{ potNo: 0, playerId: 'B', chips: 39 }] }), T))
      .toThrow(/conservation/);
    expect(rows(s.db, "SELECT * FROM settlement_outbox WHERE instance_id = 'i3'")).toEqual([]);
  });

  it('offers only the head of each instance, backs off on errors and acks after success', async () => {
    const s = room();
    for (const n of [1, 2, 3]) settleHand(s, settleInput('i1', n), T);
    const head = nextDelivery(s, T)!;
    expect(head.seq).toBe(1);
    recordOutcome(s, head, { status: 'error', error: 'timeout' }, T);
    expect(nextDelivery(s, T)).toBeNull(); // seq 2 must not overtake seq 1
    expect(nextWakeMs(s)).toBe(T + backoffMs(1));
    expect([1, 2, 3, 9, 20].map(backoffMs)).toEqual([1000, 2000, 4000, 256_000, 300_000]);
    const sent: number[] = [];
    const report = await drain(s, T + 1000, async d => { sent.push(d.seq); return { status: 'applied' }; });
    expect(sent).toEqual([1, 2, 3]);
    expect(report.sent).toBe(3);
    expect(rows(s.db, 'SELECT seq, attempts, delivered_ms FROM settlement_outbox ORDER BY seq')).toEqual([
      { seq: 1, attempts: 2, delivered_ms: T + 1000 }, { seq: 2, attempts: 1, delivered_ms: T + 1000 },
      { seq: 3, attempts: 1, delivered_ms: T + 1000 }]);
    expect(nextWakeMs(s)).toBeNull();
  });

  it('halts an instance on review without blocking other instances, until resumed', async () => {
    const s = room();
    settleHand(s, settleInput('i1', 1), T);
    settleHand(s, settleInput('i2', 1), T);
    const outcomes = await drain(s, T, async d => (d.instanceId === 'i1'
      ? { status: 'review', reason: 'digest differs' } : { status: 'applied' }));
    expect(outcomes.outcomes.map(o => o.status).sort()).toEqual(['applied', 'review']);
    expect(rows(s.db, 'SELECT instance_id, reason, detail FROM outbox_halts'))
      .toEqual([{ instance_id: 'i1', reason: 'review', detail: 'digest differs' }]);
    expect(nextDelivery(s, T + 10 ** 9)).toBeNull();
    resumeInstance(s, 'i1', T + 5);
    expect(nextDelivery(s, T + 5)!.eventId).toBe('i1:h1');
  });

  it('treats a thrown transport as a transient error', async () => {
    const s = room();
    settleHand(s, settleInput('i1', 1), T);
    const r = await drain(s, T, async () => { throw new Error('socket closed'); });
    expect(r.outcomes).toEqual([{ eventId: 'i1:h1', status: 'error' }]);
    expect(rows(s.db, 'SELECT attempts, retry_ms, delivered_ms FROM settlement_outbox'))
      .toEqual([{ attempts: 1, retry_ms: T + 1000, delivered_ms: null }]);
  });
});

it('keeps unsent rows dormant and only prunes acknowledged payloads after the recovery window', async () => {
  const s = room();
  settleHand(s, settleInput('X',1), T);
  settleHand(s, settleInput('X',2), T);
  expect(await maintainOutbox(s, T)).toBeNull();
  recordOutcome(s, nextDelivery(s, T)!, { status: 'duplicate' }, T);
  expect(await maintainOutbox(s, T+1)).toBe(T+RETENTION_MS);
  expect(await maintainOutbox(s, T+RETENTION_MS)).toBeNull();
  expect(s.sql.exec('SELECT seq FROM settlement_outbox').toArray()).toEqual([{seq:2}]);
  expect(s.sql.exec('SELECT seq FROM room_settlements').toArray()).toHaveLength(2);
  expect(nextDelivery(s, T+RETENTION_MS)?.seq).toBe(2);
});
