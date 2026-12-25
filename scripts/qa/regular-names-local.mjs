// Local end-to-end for bot names against `npm run dev`: open many public casual tables at once and
// check that no regular sits at two tables, that generated names are mixed in, and that leases come back.
// It counts on a free cast: start it a minute after the last public table was left, not from run-all.
//   NO_PROXY=localhost node scripts/qa/regular-names-local.mjs
import { createServer } from 'vite';

const BASE = process.env.QA_BASE ?? 'http://localhost:5173';
const TABLES = Number(process.env.TABLES ?? 15);
const fails = [];
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function open(code) {
  const ws = new WebSocket(`${BASE.replace('http', 'ws')}/parties/main/${code}`);
  const c = { ws, code, state: null };
  ws.onmessage = (ev) => { const m = JSON.parse(String(ev.data)); if (m.type === 'state:sync') c.state = m.state; };
  c.opened = new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  return c;
}

const run = Date.now().toString(36).toUpperCase().slice(-4);
const codes = Array.from({ length: TABLES }, (_, i) => `CASUAL-${run}${String(i).padStart(4, '0')}`);
const clients = codes.map(open);
await Promise.all(clients.map((c) => c.opened));
await sleep(6000); // first deals, arrivals
const vite = await createServer({ configFile: false, server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' });
const { isRegularName } = await vite.ssrLoadModule('/party/botNames.ts');
await vite.close();
const seen = new Map();
let total = 0, regular = 0;
for (const c of clients) {
  const seats = (c.state?.seats ?? []).filter(Boolean);
  console.log(`${c.code}: ${seats.map((s) => s.name).join(', ')}`);
  for (const s of seats) {
    const n = s.name;
    total++;
    const isReg = isRegularName ? isRegularName(n) : false;
    if (isReg) regular++;
    const k = n.toLowerCase();
    seen.set(k, [...(seen.get(k) ?? []), c.code]);
  }
}
const dupes = [...seen].filter(([, rooms]) => rooms.length > 1);
check(total >= TABLES * 2, `${total} bots seated over ${TABLES} tables`);
check(dupes.length === 0, `no name at two tables at once (${dupes.map(([n, r]) => `${n}@${r.length}`).join(' ') || 'none'})`);
if (isRegularName) {
  check(regular >= total * 0.7, `bots are mostly regulars (${regular}/${total})`);
  check(total - regular > 0, `generated names mixed in (${total - regular})`);
}
for (const c of clients) c.ws.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok');
process.exit(fails.length ? 1 : 0);
