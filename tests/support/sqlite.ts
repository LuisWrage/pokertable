/**
 * Test-only adapters on node:sqlite (Node 22, prints an ExperimentalWarning). Never imported by party/ code.
 * - sqliteRoomStorage: the subset of a Durable Object's ctx.storage used by party/persistence/outbox.ts.
 * - sqliteD1: the subset of Cloudflare D1 used by party/persistence/ingest.ts. batch() runs inside
 *   BEGIN/COMMIT and rolls back on any error, like D1's atomic batch. A failure hook simulates a crash in the
 *   middle of a batch (before commit) for the outage tests.
 */
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { RoomStorageLike, SqlValue } from '../../party/persistence/outbox';
import type { D1Like, D1PreparedLike } from '../../party/persistence/ingest';

export const MIGRATIONS = join(import.meta.dirname, '..', '..', 'migrations');

export function migrationFiles(scope: 'room' | 'global') {
  const dir = join(MIGRATIONS, scope);
  return readdirSync(dir).filter(f => f.endsWith('.sql')).sort()
    .map(name => ({ name, sql: readFileSync(join(dir, name), 'utf8').replace(/\r\n/g, '\n') }));
}

const isMulti = (sql: string) => sql.trim().replace(/;\s*$/, '').includes(';');

export function sqliteRoomStorage(db = new DatabaseSync(':memory:')): RoomStorageLike & { db: DatabaseSync } {
  return {
    db,
    sql: {
      exec<T>(query: string, ...bindings: SqlValue[]) {
        let rows: T[] = [];
        if (!bindings.length && isMulti(query)) db.exec(query);
        else rows = db.prepare(query).all(...(bindings as Array<string | number | null>)) as T[];
        return { toArray: () => rows, [Symbol.iterator]: () => rows[Symbol.iterator]() };
      },
    },
    transactionSync<T>(fn: () => T): T {
      db.exec('BEGIN');
      try {
        const result = fn();
        db.exec('COMMIT');
        return result;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
  };
}

export interface FakeD1 extends D1Like {
  db: DatabaseSync;
  /** Throw before COMMIT when the predicate matches (statement index within the batch, SQL). */
  failBatch: ((index: number, sql: string) => boolean) | null;
  /** Simulated outage: every read and batch throws a transient (non-constraint) error while true. */
  down: boolean;
  batches: number;
}

export function sqliteD1(): FakeD1 {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('CREATE TABLE d1_migrations(name TEXT PRIMARY KEY)');
  for (const m of migrationFiles('global')) {
    db.exec('BEGIN;\n' + m.sql + '\nCOMMIT;');
    db.prepare('INSERT INTO d1_migrations VALUES (?)').run(m.name);
  }
  return existingLedger(db);
}

/** For offline upgrade tests against a local, already migrated SQLite copy. */
export function existingLedger(db: DatabaseSync): FakeD1 {
  db.exec('PRAGMA foreign_keys = ON');
  const outage = () => { if (fake.down) throw new Error('D1_ERROR: Network connection lost.'); };
  const statement = (sql: string, params: unknown[] = []): D1PreparedLike & { sql: string; params: unknown[] } => ({
    sql, params,
    bind: (...values: unknown[]) => statement(sql, values),
    first: async <T>() => (outage(), db.prepare(sql).get(...(params as Array<string | number | null>)) as T | undefined) ?? null,
    all: async <T>() => ({ results: db.prepare(sql).all(...(params as Array<string | number | null>)) as T[] }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...(params as Array<string | number | null>)).changes) } }),
  });
  const fake: FakeD1 = {
    db, failBatch: null, down: false, batches: 0,
    prepare: (sql: string) => statement(sql),
    batch: async (statements: D1PreparedLike[]) => {
      outage();
      fake.batches += 1;
      db.exec('BEGIN');
      try {
        const out = statements.map((s, i) => {
          const st = s as ReturnType<typeof statement>;
          if (fake.failBatch?.(i, st.sql)) throw new Error('injected storage failure before commit');
          return { meta: { changes: Number(db.prepare(st.sql).run(...(st.params as Array<string | number | null>)).changes) } };
        });
        db.exec('COMMIT');
        return out;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
  };
  return fake;
}

export function rows<T = Record<string, unknown>>(db: DatabaseSync, sql: string, ...params: Array<string | number | null>): T[] {
  return db.prepare(sql).all(...params).map(r => ({ ...r })) as T[];
}
