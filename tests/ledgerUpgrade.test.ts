import { DatabaseSync, backup } from 'node:sqlite';
import { mkdtempSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it, vi } from 'vitest';
import { competitiveHarness } from './support/competitiveHarness';
import { existingLedger, rows, sqliteD1, sqliteRoomStorage } from './support/sqlite';
import { ledgerSender, runTransport } from '../party/persistence/transport';
import { sha256Hex } from '../party/persistence/digest';

// Only the platform is mocked. Use the actual Main.onRequest and Main.onAlarm without HTTP or a socket.
vi.mock('cloudflare:workers', () => ({ DurableObject: class {} }));
vi.mock('partyserver', () => ({
  Server: class {
    name = 'COMP-BASALT-LEDGR1';
    constructor(public ctx: unknown, public env: unknown) {}
  },
}));
async function wake(storage: ReturnType<typeof sqliteRoomStorage>, ledgerDb: ReturnType<typeof sqliteD1>) {
  const file = '../worker/index.ts';
  const { Main } = await import(file);
  const pending: Promise<void>[] = [];
  let alarm: number | null = null;
  const worker = new Main({
    waitUntil: (p: Promise<void>) => pending.push(p),
    storage: { ...storage, getAlarm: async () => alarm, setAlarm: async (t: number) => { alarm=t; } },
  }, { LEDGER_DB: ledgerDb });
  const result = await worker.onRequest(new Request('https://unit.invalid/parties/main/COMP-BASALT-LEDGR1'));
  expect(result.status).toBe(200);
  await Promise.all(pending);
  expect(alarm).not.toBeNull();
  vi.setSystemTime(alarm!);
  alarm = null;
  await worker.onAlarm();
  expect(rows(storage.db,'SELECT seq FROM settlement_outbox WHERE delivered_ms IS NULL')).toEqual([]);
}

const old = process.env.QA_OLD_SOURCE;
const ledger = process.env.QA_EMPTY_LEDGER;
// Supply a source export, and a local SQLite file after Wrangler migrations. Only write to copies.
it.runIf(!!old && !!ledger)('offline upgrade from a room without the ledger, with cold reopen, six legacy hands and four new hands', async () => {
  const { PokerTable } = await import(/* @vite-ignore */ resolve(old!, 'party/pokerTable.ts').replaceAll('\\', '/'));
  const dir = mkdtempSync(join(tmpdir(), '2f-'));
  const file = join(dir, 'room.sqlite');
  const dest = join(dir, 'ledger.sqlite');
  const source = new DatabaseSync(ledger!, { readOnly: true });
  try { await backup(source, dest); } finally { source.close(); }
  const db = existingLedger(new DatabaseSync(dest));
  const send = ledgerSender(db, 'COMP-BASALT-LEDGR1', console.error);
  let storage = sqliteRoomStorage(new DatabaseSync(file));
  const read = () => ({
    settlements: rows(storage.db, 'SELECT * FROM room_settlements ORDER BY seq'),
    events: rows<{seq:number;payload:string;event_id:string}>(storage.db,
      'SELECT seq,event_id,payload FROM settlement_outbox ORDER BY seq'),
  });
  const play = async (count: number, Table?: typeof PokerTable) => {
    const h = competitiveHarness({ roomCode:'COMP-BASALT-LEDGR1', storage, Table, seed: count });
    try {
      await h.connect('a');
      await h.join('a','Ledger');
      await h.playHands(count+1,'a');
    } finally { h.table.dispose(); }
  };
  vi.useFakeTimers();
  try {
    expect(rows(db.db, 'SELECT * FROM hands')).toEqual([]);
    await play(6, PokerTable);
    const before = read();
    expect(before.events).toHaveLength(6);
    expect(rows(storage.db, 'SELECT * FROM settlement_outbox WHERE delivered_ms IS NULL')).toHaveLength(6);
    expect(rows(storage.db, 'SELECT name FROM room_schema_migrations')).toHaveLength(3);
    storage.db.close();
    storage = sqliteRoomStorage(new DatabaseSync(file));
    await wake(storage,db);
    expect(rows(storage.db, 'SELECT name FROM room_schema_migrations')).toHaveLength(4);
    expect(rows(db.db, 'SELECT seq FROM hands')).toHaveLength(6);
    expect(read()).toEqual(before);
    await play(4);
    expect(await runTransport(storage, Date.now(), send)).toMatchObject({sent:4,failed:0});
    storage.db.close();
    storage = sqliteRoomStorage(new DatabaseSync(file));
    const after = read();
    expect(after.events.slice(0,6)).toEqual(before.events);
    expect(after.settlements.slice(0,6)).toEqual(before.settlements);
    expect(rows(storage.db,'SELECT seq FROM settlement_outbox WHERE delivered_ms IS NULL')).toEqual([]);
    expect(rows(storage.db,'SELECT seq FROM settlement_outbox WHERE context IS NULL')).toHaveLength(6);
    const expected = after.events.map((e,i) => ({seq:i+1,digest:sha256Hex(e.payload)}));
    expect(expected).toHaveLength(10);
    for (const [conn, name] of [[db.db,'hands'],[storage.db,'room_settlements']] as const) {
      expect(rows(conn,'SELECT seq,digest FROM '+name+' ORDER BY seq')).toEqual(expected);
      expect(rows(conn,'PRAGMA foreign_key_check')).toEqual([]);
    }
    expect(rows(db.db,'SELECT * FROM hand_conservation WHERE rake<>0 OR in_pot<>paid OR net<>0')).toEqual([]);
    console.log('kinds', rows(db.db,'SELECT kind,count(*) n FROM players GROUP BY kind'));
  } finally {
    vi.useRealTimers();
    storage.db.close();
    db.db.close();
    unlinkSync(file);
    unlinkSync(dest);
    rmdirSync(dir);
  }
});

const localRoom = process.env.QA_2E_ROOM;
it.runIf(!!localRoom)('replays a backup of the actual Wrangler room through the worker wake path', async () => {
  const dir = mkdtempSync(join(tmpdir(), '2f-live-fixture-'));
  const dest = join(dir, 'copy.sqlite');
  const source = new DatabaseSync(localRoom!, {readOnly: true});
  try { await backup(source,dest); } finally { source.close(); }
  const storage = sqliteRoomStorage(new DatabaseSync(dest));
  const db = sqliteD1();
  vi.useFakeTimers();
  try {
    const before = rows(storage.db,'SELECT seq,digest FROM room_settlements ORDER BY seq');
    expect(before.length).toBeGreaterThan(0);
    expect(rows(storage.db,'SELECT name FROM room_schema_migrations')).toHaveLength(3);
    await wake(storage,db);
    expect(rows(db.db,'SELECT seq,digest FROM hands ORDER BY seq')).toEqual(before);
    expect(rows(db.db,'SELECT * FROM hand_conservation WHERE rake<>0 OR in_pot<>paid OR net<>0')).toEqual([]);
  } finally {
    vi.useRealTimers();
    storage.db.close();
    db.db.close();
    unlinkSync(dest);
    rmdirSync(dir);
  }
});
