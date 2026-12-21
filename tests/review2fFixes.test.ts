/** Independent 2F re-review. Expectations describe safe behavior even where 269225c fails. */
import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { sqliteD1, sqliteRoomStorage, rows, migrationFiles, existingLedger } from './support/sqlite';
import { guardStatement, ingestHand } from '../party/persistence/ingest';
import { checkedResume } from '../party/persistence/ops';
import { ledgerSender, runTransport } from '../party/persistence/transport';
import {
  migrateRoom,
  nextDelivery,
  outboxStatus,
  recordOutcome,
  settleHand,
  type SettleInput,
} from '../party/persistence/outbox';
import { CONTEXT_VERSION } from '../party/persistence/context';

const T = Date.UTC(2026, 11, 17);
function fixture() {
  const room = sqliteRoomStorage();
  migrateRoom(room, T);
  const db = sqliteD1();
  return { room, db, send: ledgerSender(db, 'room', () => {}) };
}
function hand(n: number, ids = ['A', 'B'], instanceId = 'room'): SettleInput {
  const results = ids.map((playerId, i) => {
    const startChips = 100000 + (i ? 1 : -1) * (n - 1);
    return {
      playerId,
      visitId: 'v' + playerId,
      startChips,
      committed: 1,
      returned: 0,
      endChips: startChips + (i ? 1 : -1),
      showdown: true,
    };
  });
  return {
    instanceId,
    handId: 'h' + n,
    pool: 'practice',
    bigBlind: 10,
    startedMs: T + n * 100,
    settledMs: T + n * 100 + 10,
    results,
    awards: [{ potNo: 0, playerId: ids[1]!, chips: 2 }],
    stacks: Object.fromEntries(results.map((r) => [r.playerId, r.endChips])),
  };
}
const withContext = (h: SettleInput, kinds: Record<string, 'human' | 'ai'> = {}): SettleInput => ({
  ...h,
  context: {
    v: CONTEXT_VERSION,
    instance: { roomCode: h.instanceId, tier: 'basalt', capacity: 6, openedMs: T },
    players: h.results.map((r) => ({ id: r.playerId, kind: kinds[r.playerId] ?? 'human', name: r.playerId })),
    visits: h.results.map((r, i) => ({
      id: r.visitId,
      playerId: r.playerId,
      seat: i,
      joinedMs: T,
      startChips: r.startChips,
    })),
  },
});

it.each([5, 6])('A1 guard through migration %i rolls back both sides of the batch', async (version) => {
  const db = existingLedger(new DatabaseSync(':memory:'));
  for (const m of migrationFiles('global').slice(0, version)) db.db.exec(m.sql);
  db.db.exec('CREATE TABLE probe(n INTEGER)');
  const { room } = fixture();
  settleHand(room, withContext(hand(1)), T);
  const event = JSON.parse(nextDelivery(room, T)!.payload);
  event.seq = 2;
  await expect(
    db.batch([
      db.prepare('INSERT INTO probe VALUES (1)'),
      guardStatement(db, event, withContext(hand(1)).context!),
      db.prepare('INSERT INTO probe VALUES (2)'),
    ]),
  ).rejects.toThrow('ingest guard: seq');
  expect(rows(db.db, 'SELECT * FROM probe')).toEqual([]);
});

it('A2 deferred orphan fails at commit and a late failure leaves no registration, stats or marker', async () => {
  const { room, db, send } = fixture();
  await expect(db.batch([db.prepare("INSERT INTO legacy_players VALUES ('orphan','event',0)")])).rejects.toThrow(
    /FOREIGN KEY/,
  );
  settleHand(room, hand(1), T);
  db.failBatch = (_, sql) => sql.includes('INSERT INTO awards');
  const d = nextDelivery(room, T)!;
  expect((await send(d)).status).toBe('error');
  for (const table of ['players', 'visits', 'legacy_players', 'hands', 'results', 'awards', 'table_instances']) {
    expect(rows(db.db, 'SELECT * FROM ' + table)).toEqual([]);
  }
  db.failBatch = null;
  expect(await send(d)).toEqual({ status: 'applied' });
  expect(await send(d)).toEqual({ status: 'duplicate' });
  expect(rows(db.db, 'PRAGMA foreign_key_check')).toEqual([]);
  expect(rows(db.db, 'SELECT * FROM legacy_players')).toHaveLength(2);
});

it('A3 late error cannot overwrite a retry, backoff starts after the response', async () => {
  const { room } = fixture();
  settleHand(room, withContext(hand(1)), T);
  const stale = nextDelivery(room, T)!;
  let time = T;
  await runTransport(
    room,
    T,
    async () => {
      time += 60000;
      return { status: 'error', error: 'offline' };
    },
    1,
    () => time,
  );
  expect(recordOutcome(room, stale, { status: 'review', reason: 'late' }, time)).toBe(false);
  expect(nextDelivery(room, time + 999)).toBeNull();
  expect(nextDelivery(room, time + 1000)?.attempts).toBe(1);
});

it('L1 legacy A/B -> A/C -> A/B with an open B visit must survive a one-hand sit-out', async () => {
  const { room, db, send } = fixture();
  const last = hand(3);
  last.results[1] = hand(2).results[1];
  last.stacks.B = last.results[1].endChips;
  for (const h of [hand(1), hand(2, ['A', 'C']), last]) settleHand(room, h, T);
  await runTransport(room, T, send);
  expect.soft(outboxStatus(room, T).halted).toEqual([]);
  expect(rows(db.db, 'SELECT seq FROM hands ORDER BY seq')).toEqual([{ seq: 1 }, { seq: 2 }, { seq: 3 }]);
});

it('L2 confirming an AI must not put its legacy ranked hand into counted ranked stats', async () => {
  const { room, db, send } = fixture();
  settleHand(room, { ...hand(1), pool: 'ranked' }, T);
  await runTransport(room, T, send);
  expect(rows(db.db, 'SELECT * FROM hand_stats')).toEqual([]);
  const h = hand(1, ['A', 'C'], 'second');
  for (const r of h.results) r.visitId += 'new';
  settleHand(room, withContext(h, { A: 'ai' }), T);
  await runTransport(room, T, send);
  expect(
    rows(
      db.db,
      "SELECT s.player_id FROM hand_stats s JOIN players p ON p.id=s.player_id WHERE s.pool='ranked' AND p.kind='ai'",
    ),
  ).toEqual([]);
});

it.each([
  ['visits[0].startChips', 1234],
  ['instance.roomCode', 'unrelated'],
] as const)('I1 context-only corruption of %s is refused before registration', async (field, value) => {
  const { room, db, send } = fixture();
  settleHand(room, withContext(hand(1)), T);
  room.db.prepare('UPDATE settlement_outbox SET context=json_set(context,?,?)').run('$.' + field, value);
  await runTransport(room, T, send);
  expect
    .soft(
      rows(
        db.db,
        'SELECT room_code, start_chips FROM table_instances JOIN visits ON instance_id=table_instances.id',
      ),
    )
    .toEqual([]);
  expect(outboxStatus(room, T).halted).toHaveLength(1);
});

it('I2 closed table cannot take hands from still-open visits', async () => {
  const { room, db, send } = fixture();
  settleHand(room, withContext(hand(1)), T);
  await runTransport(room, T, send);
  db.db.prepare("UPDATE table_instances SET closed_ms=? WHERE id='room'").run(T + 150);
  settleHand(room, withContext(hand(2)), T);
  expect((await send(nextDelivery(room, T)!)).status).toBe('review');
});

it('I3 unapplied refill cannot authorize a 500 chip discontinuity', async () => {
  const { room, db, send } = fixture();
  settleHand(room, withContext(hand(1)), T);
  await runTransport(room, T, send);
  db.db.exec("INSERT INTO refills VALUES ('f','vA','manual',1,1,NULL,500)");
  const h = hand(2);
  h.results[0].startChips += 500;
  h.results[0].endChips += 500;
  h.stacks.A += 500;
  settleHand(room, withContext(h), T);
  expect((await send(nextDelivery(room, T)!)).status).toBe('review');
});

it('I4 direct pre-registered ingest cannot reuse a closed visit', async () => {
  const { room, db, send } = fixture();
  settleHand(room, withContext(hand(1)), T);
  await runTransport(room, T, send);
  db.db.prepare("UPDATE visits SET status='closed',exited_ms=? WHERE id='vA'").run(T + 150);
  settleHand(room, withContext(hand(2)), T);
  const { payload, digest } = nextDelivery(room, T)!;
  expect((await ingestHand(db, { payload, digest })).status).toBe('review');
});

it('O1 a second operator cannot release a newer halt during an outstanding ledger read', async () => {
  const { room, db, send } = fixture();
  for (const n of [1, 2]) settleHand(room, withContext(hand(n)), T);
  const stop = () => recordOutcome(room, nextDelivery(room, T)!, { status: 'review', reason: 'stop' }, T);
  expect(stop()).toBe(true);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const slow = {
    ...db,
    prepare(sql: string) {
      const stmt = db.prepare(sql);
      return {
        ...stmt,
        bind(...values: unknown[]) {
          const bound = stmt.bind(...values);
          return {
            ...bound,
            async first<R>() {
              const r = await bound.first<R>();
              await gate;
              return r;
            },
          };
        },
      };
    },
  };
  const delayed = checkedResume(room, 'room', 'room:h1', T, slow);
  expect((await checkedResume(room, 'room', 'room:h1', T, db)).ok).toBe(true);
  await runTransport(room, T, send, 1);
  expect(stop()).toBe(true);
  expect(outboxStatus(room, T).halted[0].eventId).toBe('room:h2');
  release();
  expect.soft((await delayed).ok).toBe(false);
  expect(outboxStatus(room, T).halted[0]?.eventId).toBe('room:h2');
});

it('O2 a retained earlier ACK cannot mask an unrepairable internal gap', async () => {
  const { room, db, send } = fixture();
  for (const n of [1, 2, 3]) settleHand(room, withContext(hand(n)), T);
  await runTransport(room, T, send, 1);
  // Simulate partial restoration. Ledger has h1, room only retains h1 (ACK) and h3 (pending).
  room.db.exec('DELETE FROM settlement_outbox WHERE seq=2');
  await runTransport(room, T, send);
  expect(outboxStatus(room, T).halted[0]).toMatchObject({ reason: 'gap', eventId: 'room:h3' });
  expect((await checkedResume(room, 'room', 'room:h3', T, db)).ok).toBe(false);
});

it('P1 old practice data in an MR room blocks ranked hands even after resume', async () => {
  const { room, db, send } = fixture();
  const code = 'COMP-BASALT-MRABCDEF';
  settleHand(room, hand(1, ['A', 'B'], code), T);
  settleHand(room, withContext({ ...hand(2, ['A', 'B'], code), pool: 'ranked' }), T);
  await runTransport(room, T, send);
  const halt = outboxStatus(room, T).halted[0];
  expect(halt).toMatchObject({ reason: 'review', eventId: code + ':h2' });
  expect(rows(db.db, 'SELECT seq,pool FROM hands')).toEqual([{ seq: 1, pool: 'practice' }]);
  const result = await checkedResume(room, code, halt.eventId, T, db);
  await runTransport(room, T, send);
  // No automatic reclassification. An unchanged, deterministic conflict must not be reported as resolved.
  expect(outboxStatus(room, T).halted[0]).toMatchObject({ reason: 'review', eventId: code + ':h2' });
  expect(result.ok).toBe(false);
});

it('O3 a missing ledger binding cannot authorize resume', async () => {
  const { room } = fixture();
  settleHand(room, withContext(hand(1)), T);
  expect(recordOutcome(room, nextDelivery(room, T)!, { status: 'review', reason: 'stop' }, T)).toBe(true);
  expect((await checkedResume(room, 'room', 'room:h1', T)).ok).toBe(false);
});

it('O4 resume must check that the halted event is still the actual head', async () => {
  const { room, db, send } = fixture();
  for (const n of [1, 2]) settleHand(room, withContext(hand(n)), T);
  await runTransport(room, T, send, 1);
  expect(recordOutcome(room, nextDelivery(room, T)!, { status: 'review', reason: 'stop' }, T)).toBe(true);
  room.db.exec('UPDATE settlement_outbox SET delivered_ms=NULL WHERE seq=1');
  expect((await checkedResume(room, 'room', 'room:h2', T, db)).ok).toBe(false);
});

it('L3 first real context can correct a guessed seat without losing the next hand', async () => {
  const { room, db, send } = fixture();
  settleHand(room, hand(1), T);
  const next = withContext(hand(2));
  // Seat 4 was never stored in the old event. The guessed seat 0 is not authoritative.
  next.context!.visits[0].seat = 4;
  settleHand(room, next, T);
  await runTransport(room, T, send);
  expect.soft(outboxStatus(room, T).halted).toEqual([]);
  expect(rows(db.db, 'SELECT seq FROM hands ORDER BY seq')).toEqual([{ seq: 1 }, { seq: 2 }]);
});

it('A5 a known real seat is immutable even if a different seat is free', async () => {
  const { room, db, send } = fixture();
  settleHand(room, withContext(hand(1)), T);
  const next = withContext(hand(2));
  next.context!.visits[0].seat = 4;
  settleHand(room, next, T);
  await runTransport(room, T, send);
  expect(outboxStatus(room, T).halted[0]).toMatchObject({ eventId: 'room:h2', reason: 'review' });
  expect(rows(db.db, 'SELECT seq FROM hands')).toEqual([{ seq: 1 }]);
});
