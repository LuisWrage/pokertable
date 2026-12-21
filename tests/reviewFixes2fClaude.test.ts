/**
 * Claude's additional checks for the fixes of Codex's re-review (docs/PokerTable_Codex_Review_2F_Fixes.md). Codex's
 * 25 counterexamples live in tests/review2f*.test.ts; these cover the variants the review asked for before taking
 * over the new chip guard (first visit, sit-out, parallel delivery, wrong stack, refill) and the reversible legacy
 * exits that reconcile L1 with R3 of the first review.
 */
import { describe, expect, it } from 'vitest';
import { sqliteD1, sqliteRoomStorage, rows } from './support/sqlite';
import { ingestHand } from '../party/persistence/ingest';
import { ledgerSender, runTransport } from '../party/persistence/transport';
import { migrateRoom, nextDelivery, outboxStatus, settleHand, type SettleInput } from '../party/persistence/outbox';
import { CONTEXT_VERSION } from '../party/persistence/context';

const T = Date.UTC(2026, 11, 21);
function fixture() {
  const room = sqliteRoomStorage();
  migrateRoom(room, T);
  const db = sqliteD1();
  return { room, db, send: ledgerSender(db, 'room', () => {}) };
}
function hand(n: number, ids = ['A', 'B'], instanceId = 'room'): SettleInput {
  const results = ids.map((playerId, i) => {
    const startChips = 100000 + (i ? 1 : -1) * (n - 1);
    return { playerId, visitId: 'v' + playerId, startChips, committed: 1, returned: 0, endChips: startChips + (i ? 1 : -1), showdown: true };
  });
  return { instanceId, handId: 'h' + n, pool: 'practice', bigBlind: 10, startedMs: T + n * 100, settledMs: T + n * 100 + 10,
    results, awards: [{ potNo: 0, playerId: ids[1]!, chips: 2 }],
    stacks: Object.fromEntries(results.map(r => [r.playerId, r.endChips])) };
}
const seated = (h: SettleInput, seats: Record<string, number>): SettleInput => ({
  ...h,
  context: {
    v: CONTEXT_VERSION, instance: { roomCode: h.instanceId, tier: 'basalt', capacity: 6, openedMs: T },
    players: h.results.map(r => ({ id: r.playerId, kind: 'human', name: r.playerId })),
    visits: h.results.map(r => ({ id: r.visitId, playerId: r.playerId, seat: seats[r.playerId]!, joinedMs: T, startChips: r.startChips })),
  },
});
const counts = (db: ReturnType<typeof sqliteD1>) => rows(db.db, `SELECT (SELECT count(*) FROM hands) hands,
  (SELECT count(*) FROM players) players, (SELECT count(*) FROM visits) visits, (SELECT count(*) FROM table_instances) instances,
  (SELECT count(*) FROM legacy_players) marked, (SELECT count(*) FROM legacy_visits) guessed`)[0];
/** B sits hand 2 out and comes back in hand 3 with the stack it had after hand 1 (or a wrong one). */
function sitOut(wrong = 0) {
  const three = hand(3);
  three.results[1] = { ...hand(2).results[1]!, startChips: 100001 + wrong, endChips: 100002 + wrong };
  three.stacks.B = three.results[1].endChips;
  return three;
}

describe('C1 chip guard (migration 0007)', () => {
  it('first visit is not chained; a correct stack after a sit-out passes through the fallback lookup', async () => {
    const { room, db, send } = fixture();
    settleHand(room, seated(hand(1), { A: 0, B: 1 }), T);
    settleHand(room, seated(hand(2, ['A', 'C']), { A: 0, C: 2 }), T);
    settleHand(room, seated(sitOut(), { A: 0, B: 1 }), T);
    await runTransport(room, T, send);
    expect(outboxStatus(room, T).halted).toEqual([]);
    expect(rows(db.db, 'SELECT seq FROM hands ORDER BY seq')).toEqual([{ seq: 1 }, { seq: 2 }, { seq: 3 }]);
  });

  it('a wrong stack after a sit-out is refused, nothing of the hand is stored', async () => {
    const { room, db, send } = fixture();
    settleHand(room, seated(hand(1), { A: 0, B: 1 }), T);
    settleHand(room, seated(hand(2, ['A', 'C']), { A: 0, C: 2 }), T);
    settleHand(room, seated(sitOut(7), { A: 0, B: 1 }), T);
    await runTransport(room, T, send);
    expect(outboxStatus(room, T).halted[0]).toMatchObject({ eventId: 'room:h3', reason: 'review', detail: 'ingest guard: chip chain' });
    expect(rows(db.db, 'SELECT seq FROM hands ORDER BY seq')).toEqual([{ seq: 1 }, { seq: 2 }]);
  });

  it('a wrong stack in the directly following hand is refused through the fast path', async () => {
    const { room, send } = fixture();
    settleHand(room, seated(hand(1), { A: 0, B: 1 }), T);
    const two = hand(2);
    two.results[0] = { ...two.results[0]!, startChips: 99999 + 3, endChips: 99998 + 3 };
    two.stacks.A = two.results[0].endChips;
    settleHand(room, seated(two, { A: 0, B: 1 }), T);
    await runTransport(room, T, send);
    expect(outboxStatus(room, T).halted[0]).toMatchObject({ eventId: 'room:h2', detail: 'ingest guard: chip chain' });
  });

  it('only an applied refill inside the window between the two hands explains a higher start', async () => {
    for (const [appliedMs, status] of [[T + 150, 'applied'], [T + 50, 'review'], [T + 250, 'review']] as const) {
      const { room, db, send } = fixture();
      settleHand(room, seated(hand(1), { A: 0, B: 1 }), T);
      await runTransport(room, T, send);
      db.db.prepare("INSERT INTO refills VALUES ('f','vA','manual',?,?,?,500)").run(appliedMs - 1, appliedMs - 1, appliedMs);
      const two = hand(2);
      two.results[0] = { ...two.results[0]!, startChips: two.results[0]!.startChips + 500, endChips: two.results[0]!.endChips + 500 };
      two.stacks.A = two.results[0].endChips;
      settleHand(room, seated(two, { A: 0, B: 1 }), T);
      expect((await send(nextDelivery(room, T)!)).status).toBe(status);
    }
  });

  it('parallel delivery of the same hand stores it once; the loser is answered duplicate', async () => {
    const { room, db, send } = fixture();
    settleHand(room, seated(hand(1), { A: 0, B: 1 }), T);
    const d = nextDelivery(room, T)!;
    const both = await Promise.all([send(d), send(d)]);
    expect(both.map(o => o.status).sort()).toEqual(['applied', 'duplicate']);
    expect(counts(db)).toMatchObject({ hands: 1, players: 2, visits: 2, instances: 1 });
  });
});

describe('reversible legacy exits (L1 together with R3)', () => {
  it('a guessed visit that sat out is reopened by a real context; the stand-in keeps its own seat', async () => {
    const { room, db, send } = fixture();
    settleHand(room, hand(1), T);
    settleHand(room, hand(2, ['A', 'C']), T);
    await runTransport(room, T, send);
    expect(rows(db.db, 'SELECT visit_id FROM legacy_exits')).toEqual([{ visit_id: 'vB' }]);
    settleHand(room, seated(sitOut(), { A: 0, B: 1 }), T);
    await runTransport(room, T, send);
    expect(outboxStatus(room, T).halted).toEqual([]);
    expect(rows(db.db, 'SELECT id, seat, exited_ms IS NULL AS open FROM visits ORDER BY id'))
      .toEqual([{ id: 'vA', seat: 0, open: 1 }, { id: 'vB', seat: 1, open: 1 }, { id: 'vC', seat: 2, open: 1 }]);
    expect(rows(db.db, 'SELECT * FROM legacy_exits')).toEqual([]);
    // The real context confirmed the seats of A and B; C's seat is still a guess.
    expect(rows(db.db, 'SELECT visit_id FROM legacy_visits')).toEqual([{ visit_id: 'vC' }]);
  });

  it('a visit with a real seat is never closed by a legacy row, and a room exit stays final', async () => {
    const { room, db, send } = fixture();
    const one = seated(hand(1), { A: 0, B: 1 });
    one.exits = [{ playerId: 'B', visitId: 'vB', endChips: 100001, exitedMs: T + 110 }];
    settleHand(room, one, T);
    await runTransport(room, T, send);
    settleHand(room, hand(2, ['A', 'C']), T);
    settleHand(room, sitOut(), T);
    room.db.exec("UPDATE settlement_outbox SET context = NULL WHERE seq > 1");
    await runTransport(room, T, send);
    expect(rows(db.db, "SELECT exited_ms IS NULL AS open FROM visits WHERE id = 'vA'")).toEqual([{ open: 1 }]);
    expect(outboxStatus(room, T).halted[0]).toMatchObject({ eventId: 'room:h3', detail: 'ingest guard: visit' });
    expect(rows(db.db, 'SELECT * FROM legacy_exits')).toEqual([]);
  });
});

describe('dry run and identity conflicts', () => {
  it('a probe answers "would apply" and stores nothing; the real delivery afterwards applies', async () => {
    const { room, db } = fixture();
    settleHand(room, seated(hand(1), { A: 0, B: 1 }), T);
    const d = nextDelivery(room, T)!;
    const before = counts(db);
    expect(await ingestHand(db, d, { probe: true })).toEqual({ status: 'applied' });
    expect(counts(db)).toEqual(before);
    expect(await ingestHand(db, d)).toEqual({ status: 'applied' });
    expect(await ingestHand(db, d, { probe: true })).toEqual({ status: 'duplicate' });
  });

  it('a contradicting confirmation is recorded and the player leaves stats and person counts', async () => {
    const { room, db, send } = fixture();
    settleHand(room, { ...hand(1), pool: 'ranked' }, T);
    await runTransport(room, T, send);
    const h = hand(1, ['A', 'C'], 'second');
    for (const r of h.results) r.visitId += 'new';
    settleHand(room, { ...seated(h, { A: 0, C: 1 }), context: { ...seated(h, { A: 0, C: 1 }).context!,
      players: [{ id: 'A', kind: 'ai', name: 'A' }, { id: 'C', kind: 'human', name: 'C' }] } }, T);
    await runTransport(room, T, send);
    expect(rows(db.db, 'SELECT player_id, confirmed_kind FROM identity_conflicts')).toEqual([{ player_id: 'A', confirmed_kind: 'ai' }]);
    expect(rows(db.db, 'SELECT id FROM counted_players ORDER BY id')).toEqual([{ id: 'C' }]);
    expect(rows(db.db, "SELECT count(*) n FROM results WHERE player_id = 'A'")).toEqual([{ n: 2 }]);
  });
});

describe('migration 0007 on a ledger written by the 0006 code', () => {
  it('marks the guessed visits of "Altbestand" players, keeps every row, and the new code continues', async () => {
    const { DatabaseSync } = await import('node:sqlite');
    const { existingLedger, migrationFiles } = await import('./support/sqlite');
    const raw = new DatabaseSync(':memory:');
    raw.exec('PRAGMA foreign_keys = ON');
    const files = migrationFiles('global');
    // Later migrations (0008 accounts) are not part of this upgrade step: 0007 is the 7th file.
    expect(files[6]!.name).toBe('0007_guard_cost_provenance.sql');
    for (const m of files.slice(0, 6)) raw.exec('BEGIN;\n' + m.sql + '\nCOMMIT;');
    // State as the 0006 code leaves it after one legacy hand (A, B marked, visits without seat provenance).
    const { room, send } = fixture();
    settleHand(room, hand(1), T);
    const d = nextDelivery(room, T)!;
    raw.exec(`BEGIN; INSERT INTO table_instances VALUES ('room','room','practice',NULL,6,${T + 100},NULL);
      INSERT INTO legacy_players VALUES ('A','room:h1',${T + 100}),('B','room:h1',${T + 100});
      INSERT INTO players VALUES ('A','human',NULL,'A','id:A',${T},NULL),('B','human',NULL,'B','id:B',${T},NULL);
      INSERT INTO visits(id,instance_id,player_id,seat,status,joined_ms,start_chips,entry_bb)
        VALUES ('vA','room','A',0,'playing',${T + 100},99999,10),('vB','room','B',1,'playing',${T + 100},100000,10); COMMIT;`);
    const e = JSON.parse(d.payload);
    raw.prepare('INSERT INTO hands VALUES (?,?,?,?,?,?,?,?,?,0)').run(e.eventId, 'room', 'h1', 'practice', 1, 10, e.startedMs, e.settledMs, d.digest);
    for (const r of e.results) {
      raw.prepare('INSERT INTO results VALUES (?,?,?,?,?,?,?,?,?)').run(e.eventId, 'room', r.playerId, r.visitId, r.startChips,
        r.committed, r.returned, r.endChips, r.showdown ? 1 : 0);
    }
    const before = rows(raw, 'SELECT * FROM visits ORDER BY id');
    raw.exec('BEGIN;\n' + files[6]!.sql + '\nCOMMIT;');
    expect(rows(raw, 'SELECT * FROM visits ORDER BY id')).toEqual(before);
    expect(rows(raw, 'SELECT visit_id FROM legacy_visits ORDER BY visit_id')).toEqual([{ visit_id: 'vA' }, { visit_id: 'vB' }]);
    expect(rows(raw, 'PRAGMA foreign_key_check')).toEqual([]);
    const db = existingLedger(raw);
    expect(await ingestHand(db, d)).toEqual({ status: 'duplicate' });
    // Next legacy hand: B sits out (provisional exit), C takes a free seat.
    settleHand(room, hand(2, ['A', 'C']), T);
    room.db.exec('UPDATE settlement_outbox SET delivered_ms = 1 WHERE seq = 1');
    await runTransport(room, T, ledgerSender(db, 'room', () => {}));
    expect(rows(raw, 'SELECT id, seat, exited_ms IS NULL AS open FROM visits ORDER BY id'))
      .toEqual([{ id: 'vA', seat: 0, open: 1 }, { id: 'vB', seat: 1, open: 0 }, { id: 'vC', seat: 2, open: 1 }]);
    void send;
  });
});
