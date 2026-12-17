/** Independent acceptance checks by Codex (2F review). All 14 must stay green; never weaken an assertion. */
import { competitiveHarness } from './support/competitiveHarness';
import { sha256Hex } from '../party/persistence/digest';
import { describe, expect, it, vi } from 'vitest';
import { sqliteD1, sqliteRoomStorage, rows } from './support/sqlite';
import { ingestHand } from '../party/persistence/ingest';
import { ledgerSender, runTransport } from '../party/persistence/transport';
import { migrateRoom, settleHand, nextDelivery, recordOutcome, outboxStatus, OUTBOX_LIMIT,
  type SettleInput } from '../party/persistence/outbox';

const T = Date.UTC(2026, 11, 17);
function fixture() {
  const room = sqliteRoomStorage();
  migrateRoom(room,T);
  const db = sqliteD1();
  const send = ledgerSender(db,'room',()=>{});
  return {room, db, send};
}
function hand(n: number, ids=['A','B']): SettleInput {
  const results = ids.map((playerId,i) => {
    const startChips = 100000 + (i ? 1 : -1)*(n-1);
    return {playerId, visitId:'v'+playerId,startChips,committed:1,returned:0,
      endChips:startChips+(i ? 1 : -1),showdown:true};
  });
  return {instanceId:'room',handId:'h'+n,pool:'practice',bigBlind:10,startedMs:T+n*100,settledMs:T+n*100+10,
    results,awards:[{potNo:0,playerId:ids[1],chips:2}],
    stacks:Object.fromEntries(results.map(r=>[r.playerId,r.endChips]))};
}
// Fixed on claude/project-thread-uny3if: part of the regular suite since then (REVIEW_2F no longer needed).
describe('2F review', () => {
  it('R1: local payload changed after settlement must not be acknowledged',async()=>{
    const {room,db,send}=fixture();
    settleHand(room,hand(1),T);
    room.db.exec("UPDATE settlement_outbox SET payload=json_set(payload,'$.bigBlind',20)");
    await runTransport(room,T,send);
    expect.soft(rows(db.db,'SELECT bb FROM hands')).toEqual([]);
    expect(outboxStatus(room,T).pending).toBe(1);
  });

  it('R2: conflicting concurrent registration must not displace the winning seats',async()=>{
    const {room,db}=fixture();
    const other=fixture().room;
    settleHand(room,hand(1),T);
    settleHand(other,hand(1,['C','D']),T);
    const outcomes=await Promise.all([room,other].map(r=>ingestHand(db,nextDelivery(r,T)!)));
    expect(outcomes.map(o=>o.status).sort()).toEqual(['applied','review']);
    expect(rows(db.db,'SELECT seq FROM hands')).toEqual([{seq:1}]);
    expect.soft(rows(db.db,'SELECT count(*) n FROM players')).toEqual([{n:2}]);
    expect(rows(db.db,`SELECT r.player_id FROM results r JOIN visits v ON r.visit_id=v.id
      WHERE v.exited_ms IS NOT NULL`)).toEqual([]);
  });

  it('R3: changing legacy result order cannot close a visit still in this hand',async()=>{
    const {room,db,send}=fixture();
    settleHand(room,hand(1),T);
    const two=hand(2,['B','C']);
    two.results[0].startChips=100001;
    two.results[0].endChips=100000;
    two.stacks.B=100000;
    settleHand(room,two,T);
    await runTransport(room,T,send);
    expect(rows(db.db,'SELECT seq FROM hands ORDER BY seq')).toEqual([{seq:1},{seq:2}]);
    expect(rows(db.db,"SELECT player_id FROM visits WHERE exited_ms IS NULL ORDER BY player_id"))
      .toEqual([{player_id:'B'},{player_id:'C'}]);
  });

  it('R4: structurally invalid event must halt rather than retry forever',async()=>{
    const {room,send}=fixture();
    settleHand(room,hand(1),T);
    room.db.exec("UPDATE settlement_outbox SET payload='{}'");
    room.sql.exec('UPDATE room_settlements SET digest=?',sha256Hex('{}'));
    const run=await runTransport(room,T,send);
    expect.soft(run.nextAlarmMs).toBeNull();
    expect(outboxStatus(room,T).halted).toHaveLength(1);
  });

  it('R5: a late gap after a successful acknowledgement must not rewind the instance',async()=>{
    const {room,send}=fixture();
    settleHand(room,hand(1),T);
    settleHand(room,hand(2),T);
    await runTransport(room,T,send,1);
    const two=nextDelivery(room,T)!;
    await runTransport(room,T,send,1);
    recordOutcome(room,two,{status:'gap',missingSeq:1},T+1);
    expect(outboxStatus(room,T).pending).toBe(0);
  });

  it('R6: malformed stored context must not turn into a legacy ranked human',async()=>{
    const {room,db,send}=fixture();
    settleHand(room,{...hand(1),pool:'ranked'},T);
    room.db.exec(`UPDATE settlement_outbox SET context='{"v":99}'`);
    await runTransport(room,T,send);
    expect(rows(db.db,'SELECT kind FROM players')).toEqual([]);
  });

  it('R7: no unexplained jump within a visit, even with balanced individual hands',async()=>{
    const {room,db,send}=fixture();
    settleHand(room,hand(1),T);
    const two=hand(2);
    two.results[0].startChips+=500;
    two.results[0].endChips+=500;
    two.stacks.A+=500;
    settleHand(room,two,T);
    await runTransport(room,T,send);
    expect(rows(db.db,'SELECT seq FROM hand_conservation WHERE in_pot<>paid+rake OR net<>-rake')).toEqual([]);
    expect(rows(db.db,'SELECT seq FROM hands ORDER BY seq')).toEqual([{seq:1}]);
  });

  it('R8: pool change halts without partially registering the next hand',async()=>{
    const {room,db,send}=fixture();
    settleHand(room,hand(1),T);
    settleHand(room,{...hand(2,['C','D']),pool:'ranked'},T);
    await runTransport(room,T,send);
    expect(outboxStatus(room,T).halted[0].reason).toBe('review');
    expect(rows(db.db,'SELECT count(*) n FROM players')).toEqual([{n:2}]);
  });

  it('R9: old ack pruned, backup has lost history, stop on a real missing sequence',async()=>{
    const {room,send}=fixture();
    settleHand(room,hand(1),T);
    await runTransport(room,T,send);
    const later=T+8*86400000;
    await runTransport(room,later);
    settleHand(room,hand(2),later);
    await runTransport(room,later,fixture().send);
    expect(outboxStatus(room,later)).toMatchObject({pending:1,halted:[{reason:'gap'}]});
  });

  it('R10: one full real batch from 10,000 valid pending rows preserves all undelivered rows',async()=>{
    const {room,db,send}=fixture();
    for(let i=1;i<=OUTBOX_LIMIT;i++) settleHand(room,hand(i),T+i);
    expect(outboxStatus(room,T+OUTBOX_LIMIT).full).toBe(true);
    const run=await runTransport(room,T+OUTBOX_LIMIT,send);
    expect(run).toMatchObject({sent:50,failed:0,nextAlarmMs:T+OUTBOX_LIMIT+250});
    expect(outboxStatus(room,T+OUTBOX_LIMIT)).toMatchObject({pending:9950,delivered:0,full:false});
    expect(rows(db.db,'SELECT count(*) n,max(seq) last FROM hands')).toEqual([{n:50,last:50}]);
    expect(nextDelivery(room,T+OUTBOX_LIMIT)?.seq).toBe(51);
  },120000);

  it('R11: a cold MR room must not settle practice hands with AI before matcher attachment',async()=>{
    vi.useFakeTimers();
    const {room}=fixture();
    const h=competitiveHarness({roomCode:'COMP-BASALT-MRABCDEF',storage:room});
    try {
      await h.connect('a');
      await h.join('a','Ledger');
      for (let i=0; i<200 && !nextDelivery(room,Date.now()); i++) await h.play(50,'a');
      const first=nextDelivery(room,Date.now());
      if (first) {
        expect.soft(JSON.parse(first.payload).pool).toBe('ranked');
        expect(JSON.parse(first.context!).players.filter((p:{kind:string})=>p.kind==='ai')).toHaveLength(0);
      } else {
        expect(h.state('a').seats.filter(Boolean).length).toBeLessThanOrEqual(1);
      }
    } finally { h.table.dispose(); vi.useRealTimers(); }
  });

  it('R12: provider error details cannot echo a payload field into logs or status',async()=>{
    const {room,db}=fixture();
    settleHand(room,hand(1),T);
    const lines:unknown[]=[];
    const marker='PRIVATE_TEST_MARKER';
    db.batch=async()=>{throw new Error('D1_ERROR: bind failed '+marker);};
    await runTransport(room,T,ledgerSender(db,'room',l=>lines.push(l)));
    expect(JSON.stringify([lines,outboxStatus(room,T)])).not.toContain(marker);
  });

  it('R13: a slow failed attempt must still back off after it completes',async()=>{
    vi.useFakeTimers();
    try {
      vi.setSystemTime(T);
      const {room}=fixture();
      settleHand(room,hand(1),T);
      const run=await runTransport(room,T,async()=>{
        vi.setSystemTime(T+10000);
        return {status:'error',error:'timeout'};
      });
      expect(run.nextAlarmMs).toBeGreaterThanOrEqual(Date.now()+1000);
    } finally { vi.useRealTimers(); }
  });

  it('R14: a missing sequence still in local retention is delivered before the head',async()=>{
    const {room,send}=fixture();
    settleHand(room,hand(1),T);
    await runTransport(room,T,send);
    settleHand(room,hand(2),T);
    const restored=fixture();
    const run=await runTransport(room,T,restored.send);
    expect(run).toMatchObject({sent:3,failed:1});
    expect(rows(restored.db.db,'SELECT seq FROM hands ORDER BY seq')).toEqual([{seq:1},{seq:2}]);
    expect(outboxStatus(room,T)).toMatchObject({pending:0,delivered:2,halted:[]});
  });
});
