/** Local only. Disposable QA binding, no credentials or remote bindings. */
import type { Miniflare } from 'miniflare';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { migrationFiles } from './support/sqlite';
import { ingestHand, type D1Like } from '../party/persistence/ingest';
import { encodeEvent } from '../party/persistence/event';

type LocalDB = Awaited<ReturnType<Miniflare['getD1Database']>>;
let db: LocalDB;
let dispose: (() => Promise<void>) | undefined;

beforeAll(async () => {
  const { getPlatformProxy, unstable_splitSqlQuery } = await import('wrangler');
  const mf = await getPlatformProxy<{ LEDGER_DB: LocalDB }>({
    configPath: 'scripts/qa/d1-probe/wrangler.jsonc',
    envFiles: [],
    persist: false,
    remoteBindings: false,
  });
  dispose = () => mf.dispose();
  db = mf.env.LEDGER_DB;
  for (const { sql } of migrationFiles('global')) {
    await db.batch(unstable_splitSqlQuery(sql).map((s) => db.prepare(s)));
  }
}, 60000);
afterAll(async () => {
  await dispose?.();
});

it('A4 local D1 rejects a mid-batch guard failure and an orphan at commit without residue', async () => {
  await db.prepare('CREATE TABLE probe(n INTEGER)').run();
  const first = db.prepare('INSERT INTO probe VALUES (1)');
  const guard = db.prepare("INSERT INTO ingest_guard VALUES ('x','x','h',2,'practice','[]','[]','[]')");
  await expect(db.batch([first, guard])).rejects.toThrow(/ingest guard: seq/);
  expect(await db.prepare('SELECT count(*) AS n FROM probe').first('n')).toBe(0);
  const marker = db.prepare("INSERT INTO legacy_players VALUES ('orphan','event',0)");
  // workerd can redact commit errors as internal error + reference. Verify rollback directly.
  await expect(db.batch([first, marker])).rejects.toThrow(/FOREIGN KEY|internal error.*reference/i);
  expect(await db.prepare('SELECT count(*) AS n FROM probe').first('n')).toBe(0);
  expect(await db.prepare('SELECT count(*) AS n FROM legacy_players').first('n')).toBe(0);
});

it('C1: doubling visit history should cost at most three times as many reads per hand', async () => {
  const start = Date.UTC(2026, 11, 21);
  const samples = new Map<number, number>();
  for (let n = 1; n <= 100; n++) {
    let reads = 0,
      guard = 0,
      writes = 0;
    const measured = {
      prepare(sql: string) {
        return {
          bind(...args: unknown[]) {
            const stmt = db.prepare(sql).bind(...args);
            return {
              stmt,
              async first() {
                const r = await stmt.all();
                reads += r.meta.rows_read;
                return r.results[0];
              },
            };
          },
        };
      },
      async batch(stmts: { stmt: ReturnType<typeof db.prepare> }[]) {
        const ret = await db.batch(stmts.map((s) => s.stmt));
        guard = ret[0].meta.rows_read;
        for (const r of ret) {
          reads += r.meta.rows_read;
          writes += r.meta.rows_written;
        }
        return ret;
      },
    };
    const results = Array.from({ length: 6 }, (_, i) => {
      const net = i === 0 ? 5 : -1;
      const endChips = 10000 + n * net;
      return {
        playerId: 'p' + i,
        visitId: 'v' + i,
        committed: 1,
        returned: 0,
        showdown: true,
        startChips: endChips - net,
        endChips,
      };
    });
    const e = encodeEvent({
      v: 1,
      eventId: 'bench:h' + n,
      instanceId: 'bench',
      handId: 'h' + n,
      pool: 'practice',
      seq: n,
      bigBlind: 10,
      startedMs: start + n * 1000,
      settledMs: start + n * 1000 + 30,
      results,
      awards: [{ potNo: 0, playerId: 'p0', chips: 6 }],
      exits: [],
    });
    const context = JSON.stringify({
      v: 1,
      instance: { roomCode: 'bench', tier: 'basalt', capacity: 6, openedMs: start },
      players: results.map((r) => ({ id: r.playerId, kind: 'human', name: r.playerId })),
      visits: results.map((r, seat) => ({
        id: r.visitId,
        playerId: r.playerId,
        seat,
        joinedMs: start,
        startChips: r.startChips,
      })),
    });
    expect(await ingestHand(measured as unknown as D1Like, { ...e, context })).toEqual({ status: 'applied' });
    if ([1, 20, 50, 100].includes(n)) console.log({ n, reads, guard, writes });
    samples.set(n, reads);
  }
  // A linear lookup with generous headroom passes. Quadratic scans do not.
  expect(samples.get(100)).toBeLessThanOrEqual(3 * samples.get(50)!);
}, 60000);
