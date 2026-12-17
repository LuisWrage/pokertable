/** Decision 4: internal operations path (status, checked resume, wake). */
import { describe, expect, it } from 'vitest';
import { sqliteD1, sqliteRoomStorage, rows } from './support/sqlite';
import { ledgerSender, runTransport } from '../party/persistence/transport';
import { migrateRoom, outboxStatus, settleHand, type SettleInput } from '../party/persistence/outbox';
import { checkedResume, poolMismatches, tokenMatches } from '../party/persistence/ops';

const T = Date.UTC(2026, 11, 17);
function fixture() {
  const room = sqliteRoomStorage();
  migrateRoom(room, T);
  const db = sqliteD1();
  return { room, db, send: ledgerSender(db, 'room', () => {}) };
}
function hand(n: number, bigBlind = 10): SettleInput {
  const results = ['A', 'B'].map((playerId, i) => {
    const startChips = 100000 + (i ? 1 : -1) * (n - 1);
    return { playerId, visitId: 'v' + playerId, startChips, committed: 1, returned: 0, endChips: startChips + (i ? 1 : -1), showdown: true };
  });
  return { instanceId: 'room', handId: 'h' + n, pool: 'practice', bigBlind, startedMs: T + n * 100, settledMs: T + n * 100 + 10,
    results, awards: [{ potNo: 0, playerId: 'B', chips: 2 }], stacks: Object.fromEntries(results.map(r => [r.playerId, r.endChips])) };
}

describe('ops: checked resume', () => {
  it('refuses when not halted or when the halt moved to another event', async () => {
    const { room, db, send } = fixture();
    settleHand(room, hand(1), T);
    expect(await checkedResume(room, 'room', 'room:h1', T, db)).toEqual({ ok: false, reason: 'not halted' });
    // Ledger already has h1 with another digest (e.g. bigBlind 20): review halt.
    const other = fixture().room;
    settleHand(other, hand(1, 20), T);
    await runTransport(other, T, send);
    await runTransport(room, T, send);
    expect(outboxStatus(room, T).halted[0]).toMatchObject({ eventId: 'room:h1', reason: 'review' });
    expect((await checkedResume(room, 'room', 'room:h0', T, db)).reason).toBe('halt is on another event');
  });

  it('refuses while the ledger holds the event with another digest, or the ledger is unreachable', async () => {
    const { room, db, send } = fixture();
    const other = fixture().room;
    settleHand(other, hand(1, 20), T);
    await runTransport(other, T, send);
    settleHand(room, hand(1), T);
    await runTransport(room, T, send);
    expect(await checkedResume(room, 'room', 'room:h1', T, db))
      .toEqual({ ok: false, reason: 'ledger holds this event with another digest' });
    db.down = true;
    expect((await checkedResume(room, 'room', 'room:h1', T, db)).reason).toBe('ledger unreachable, resume refused');
    expect(outboxStatus(room, T).halted).toHaveLength(1);
  });

  it('refuses when the head no longer matches its room receipt', async () => {
    const { room, db, send } = fixture();
    settleHand(room, hand(1), T);
    room.db.exec("UPDATE settlement_outbox SET payload = json_set(payload, '$.bigBlind', 20)");
    await runTransport(room, T, send);
    const r = await checkedResume(room, 'room', 'room:h1', T, db);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/receipt check/);
  });

  it('resumes after the operator fixed the cause; delivery then continues in order', async () => {
    const { room, db, send } = fixture();
    const other = fixture().room;
    settleHand(other, hand(1, 20), T);
    await runTransport(other, T, send);
    settleHand(room, hand(1), T);
    await runTransport(room, T, send);
    // Operator removes the conflicting foreign row in the ledger (cause fixed), then resumes.
    db.db.exec("DELETE FROM awards; DELETE FROM results; DELETE FROM hands;");
    expect(await checkedResume(room, 'room', 'room:h1', T + 1, db)).toEqual({ ok: true, reason: 'resumed after review' });
    expect(await runTransport(room, T + 1, send)).toMatchObject({ sent: 1, failed: 0 });
    expect(rows(db.db, 'SELECT bb FROM hands')).toEqual([{ bb: 10 }]);
    expect(outboxStatus(room, T + 1)).toMatchObject({ pending: 0, halted: [] });
  });

  it('refuses a gap resume when the ledger expects a seq the room no longer keeps', async () => {
    const { room, send } = fixture();
    settleHand(room, hand(1), T);
    await runTransport(room, T, send);
    const later = T + 8 * 86_400_000;
    await runTransport(room, later); // prunes acknowledged seq 1
    settleHand(room, hand(2), later);
    const restored = fixture(); // ledger restored without seq 1
    await runTransport(room, later, restored.send);
    expect(outboxStatus(room, later).halted[0]).toMatchObject({ reason: 'gap' });
    expect(await checkedResume(room, 'room', 'room:h2', later, restored.db))
      .toEqual({ ok: false, reason: 'ledger expects seq 1, room keeps only from 2' });
  });
});

describe('ops: pool mismatch report (decision 3)', () => {
  it('counts rows whose pool differs from the matchmaker code, read-only', () => {
    const { room } = fixture();
    settleHand(room, hand(1), T);
    settleHand(room, hand(2), T);
    const before = rows(room.db, 'SELECT * FROM settlement_outbox ORDER BY seq');
    expect(poolMismatches(room, 'ranked')).toEqual({ rows: 2, firstSeq: 1 });
    expect(poolMismatches(room, 'practice')).toEqual({ rows: 0, firstSeq: null });
    expect(poolMismatches(room, null)).toEqual({ rows: 0, firstSeq: null });
    expect(rows(room.db, 'SELECT * FROM settlement_outbox ORDER BY seq')).toEqual(before);
  });
});

describe('ops: token', () => {
  const secret = 'x'.repeat(40);
  it('accepts only the exact token and never a short or missing configuration', () => {
    expect(tokenMatches(secret, secret)).toBe(true);
    expect(tokenMatches(secret + 'y', secret)).toBe(false);
    expect(tokenMatches('x'.repeat(39), secret)).toBe(false);
    expect(tokenMatches(null, secret)).toBe(false);
    expect(tokenMatches('short', 'short')).toBe(false);
    expect(tokenMatches(secret, undefined)).toBe(false);
  });
});
