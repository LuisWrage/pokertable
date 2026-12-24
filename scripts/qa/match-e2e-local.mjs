// The matchmaker end to end against `npm run dev`: lobby API -> seat hold -> WebSocket join -> sim fill -> hand.
//   NO_PROXY=localhost node scripts/qa/match-e2e-local.mjs
import { signIn, someone } from './local-account.mjs';

const BASE = process.env.QA_BASE ?? 'http://localhost:5173';
const [Cookie, strangerCookie] = await Promise.all([signIn(BASE, someone()), signIn(BASE, someone())]);
const me = someone();
const fails = [];
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };
const post = (p, body) => fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie }, body: JSON.stringify(body) }).then((r) => r.json());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const pid = 'e2e_' + Math.random().toString(36).slice(2, 12);
const [a, b] = await Promise.all([
  post('/api/match/request', { playerId: pid, pool: 'practice', tier: 'basalt', rating: 1200, preference: 'existing' }),
  post('/api/match/request', { playerId: pid, pool: 'practice', tier: 'basalt', rating: 1200, preference: 'existing' }),
]);
check(a.status === 'reserved' && b.reservationId === a.reservationId, `double click -> one hold (${a.roomCode} seat ${a.seatIndex})`);

const other = await post('/api/match/request', { playerId: pid + 'x', pool: 'practice', tier: 'basalt', rating: 1210, preference: 'existing' });
check(other.status === 'reserved' && other.roomCode === a.roomCode && other.seatIndex !== a.seatIndex, `second person same table, other chair (${other.seatIndex})`);
await post('/api/match/cancel', { playerId: pid + 'x' });

const people = async () => (await fetch(`${BASE}/api/match/list?pool=practice&tier=basalt`).then((r) => r.json())).tables.find((t) => t.roomCode === a.roomCode)?.humans ?? 0;
const before = await people();
const ws = new WebSocket(`${BASE.replace('http', 'ws')}/parties/main/${a.roomCode}`, { headers: { Cookie } });
let state = null; const errors = [];
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.type === 'state:sync') state = m.state; if (m.type === 'error') errors.push(m.code); };
await new Promise((r) => (ws.onopen = r));
ws.send(JSON.stringify({ type: 'seat:join', seatIndex: (a.seatIndex + 1) % 6, name: me, competitive: { buyIn: 1500, strikesInLast24h: 0, currentRp: 1200 }, matchReservationId: a.reservationId }));
await sleep(1500);
const mine = state?.seats?.findIndex((s) => s && s.name === me);
check(mine === a.seatIndex, `seated exactly on the held chair (${mine}); errors ${errors.join(',') || '-'}`);

const after = await people();
check(after === before + 1, `directory learned the seat from the room report (people there: ${before}, then ${after})`);

// A stranger trying to take a held or used reservation id.
const ws2 = new WebSocket(`${BASE.replace('http', 'ws')}/parties/main/${a.roomCode}`, { headers: { Cookie: strangerCookie } });
const err2 = [];
ws2.onmessage = (e) => { const m = JSON.parse(e.data); if (m.type === 'error') err2.push(m.code); };
await new Promise((r) => (ws2.onopen = r));
ws2.send(JSON.stringify({ type: 'seat:join', seatIndex: 0, name: 'Fremd', competitive: { buyIn: 1500, strikesInLast24h: 0, currentRp: 1200 }, matchReservationId: a.reservationId }));
await sleep(1000);
check(err2.includes('RESERVATION_EXPIRED'), `used reservation cannot be reused (${err2.join(',')})`);
ws2.close();

// Fresh practice table: opponents arrive after ~4-8 s and ~9-15 s, then a hand starts.
const t0 = Date.now();
let filledAt = null;
while (Date.now() - t0 < 30_000) {
  await sleep(500);
  const n = state?.seats?.filter(Boolean).length ?? 0;
  if (n >= 2 && filledAt === null) filledAt = Date.now() - t0;
  if (state?.handId && state?.street && n >= 3) break;
}
const seated = state?.seats?.filter(Boolean).length ?? 0;
check(filledAt !== null && filledAt <= 10_000, `first opponent after ${filledAt} ms`);
check(seated >= 3 && seated <= 5, `table filled to ${seated} of 6 (target 5, one chair stays free)`);
check(Boolean(state?.handId), `a hand runs (${state?.handId ?? '-'}, ${state?.street ?? '-'})`);
check(!!state && !/isSimulatedOpponent|isBot|bot-/.test(JSON.stringify(state)), 'no private seat flags in mixed state');
ws.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall local e2e checks passed');
process.exit(fails.length ? 1 : 0);
