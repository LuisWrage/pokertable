/**
 * QA ONLY: run the probe against a real D1 through the Cloudflare D1 HTTP API (no worker needed). Its `batch`
 * runs all statements in one transaction, like the Workers binding (checked: a failing 3rd statement rolled back
 * a CREATE TABLE and an INSERT before it).
 *   D1_ID=<database id> npx tsx scripts/qa/d1-probe/d1-http.ts
 */
import { runProbe, type ProbeDb } from './index';

const account = process.env.CLOUDFLARE_ACCOUNT_ID!, token = process.env.CLOUDFLARE_API_TOKEN!, id = process.env.D1_ID!;
const url = `https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${id}/query`;
let calls = 0;

async function post(body: unknown): Promise<Array<{ results: Record<string, unknown>[]; meta: { changes: number } }>> {
  calls++;
  const r = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json() as { success: boolean; errors: Array<{ message: string }>; result: Array<{ results: Record<string, unknown>[]; meta: { changes: number } }> };
  if (!j.success) throw new Error(`D1_ERROR: ${j.errors.map(e => e.message).join('; ')}`);
  return j.result;
}

class Stmt {
  constructor(readonly sql: string, readonly params: unknown[] = []) {}
  bind(...values: unknown[]) { return new Stmt(this.sql, values); }
  async all<T>() { return { results: (await post({ sql: this.sql, params: this.params }))[0]!.results as T[] }; }
  async first<T>() { return ((await this.all<T>()).results[0] ?? null) as T | null; }
  async run() { return { meta: (await post({ sql: this.sql, params: this.params }))[0]!.meta }; }
}

const db = {
  prepare: (sql: string) => new Stmt(sql),
  batch: async (stmts: Stmt[]) => (await post({ batch: stmts.map(s => ({ sql: s.sql, params: s.params })) })).map(r => ({ meta: r.meta })),
} as unknown as ProbeDb;

const t = Date.now();
const res = await runProbe(db);
console.log(JSON.stringify({ ...res, httpCalls: calls, totalMs: Date.now() - t }, null, 2));
process.exit(res.allOk ? 0 : 1);
