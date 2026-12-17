// Local end-to-end for public Casual (wrangler dev, local Durable Objects only, no external worker):
// two clients, /api/match/watch, real table switch, join, abort-free double tap, six-person cap, sleeping table.
//   npx wrangler dev --local --config wrangler.matchmaking-local.jsonc --port 8787
//   NO_PROXY=localhost node scripts/qa/casual-hop-local.mjs
const BASE = process.env.BASE ?? 'http://localhost:8787';
const fails = [];
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Each client its own documentation-range address, so the per-IP budget of one does not touch the other.
const watch = (ip, exclude) => fetch(`${BASE}/api/match/watch`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify({ exclude }),
}).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));

function client(code, name) {
  const ws = new WebSocket(`${BASE.replace('http', 'ws')}/parties/main/${code}`);
  const c = { ws, state: null, errors: [], auth: null, name, autoplay: true };
  ws.onmessage = (ev) => {
    const m = JSON.parse(String(ev.data));
    if (m.type === 'state:sync') {
      c.state = m.state;
      // Seated clients play along (check, else fold) so hands finish without waiting for every shot clock.
      const me = c.auth && m.state.seats.find((x) => x?.playerId === c.auth.playerId);
      if (c.autoplay && me && m.state.activeSeatIndex === me.seatIndex) {
        const action = me.currentBet >= m.state.currentHighBet ? 'check' : 'fold';
        setTimeout(() => ws.readyState === 1 && c.send({ type: 'game:action', handId: m.state.handId, actionSeq: m.state.actionSeq, action }), 150);
      }
    }
    if (m.type === 'error') c.errors.push(m.code);
    if (m.type === 'session:auth') c.auth = m;
  };
  c.open = new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  c.send = (m) => ws.send(JSON.stringify(m));
  c.until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn(c)) return true; await sleep(50); } return false; };
  return c;
}

const a1 = await watch('192.0.2.11');
check(a1.status === 200 && /^CASUAL-[A-Z0-9]{8}$/.test(a1.body?.roomCode ?? ''), `client 1 gets a public code (${a1.body?.roomCode})`);
const A = a1.body.roomCode;
const c1 = client(A, 'Ana'); await c1.open;
check(await c1.until((c) => !!c.state?.handId), `table A deals at once on the first visit (${c1.state?.street})`);
check(c1.state?.config.maxSeats === 6 && c1.state?.config.bigBlind === 10, 'table A is 6-max 5/10');
check(!/isBot|isSimulatedOpponent|bot-/.test(JSON.stringify(c1.state)), 'no private seat flags on the wire');
await sleep(800); // let the room report reach the directory

const b1 = await watch('192.0.2.11', A);
check(b1.status === 200 && b1.body.roomCode !== A, `"Nächster Tisch" excludes A (${b1.body?.roomCode})`);
const B = b1.body.roomCode;
c1.ws.close();
const c1b = client(B, 'Ana'); await c1b.open;
check(await c1b.until((c) => !!c.state?.handId), 'client 1 now watches a running table B');
await sleep(800);

const a2 = await watch('192.0.2.12');
check([A, B].includes(a2.body?.roomCode), `client 2 is routed to a running table (${a2.body?.roomCode})`);
const c2 = client(B, 'Ben'); await c2.open;
await c2.until((c) => !!c.state);
// Double tap: two joins in a row, one chair.
c2.send({ type: 'seat:join', seatIndex: 0, name: 'Ben' });
c2.send({ type: 'seat:join', seatIndex: 0, name: 'Ben' });
c1b.send({ type: 'seat:join', seatIndex: 0, name: 'Ana' });
await c2.until((c) => c.state?.seats.filter((s) => s?.name === 'Ben').length === 1 && c.state?.seats.some((s) => s?.name === 'Ana'), 12000);
const s = c2.state;
check(s?.seats.filter((x) => x?.name === 'Ben').length === 1, 'double tap seats Ben once');
check(s?.seats.some((x) => x?.name === 'Ana'), 'Ana seated at table B');
check(s?.seats.find((x) => x?.name === 'Ben')?.stack === 1000, 'buy-in is exactly 100 BB');

// Up to six people: four more sockets join B.
const more = ['Cem', 'Dia', 'Eli', 'Fin', 'Gus'].map((n) => client(B, n));
await Promise.all(more.map((c) => c.open));
for (const c of more) { await c.until((x) => !!x.state); c.send({ type: 'seat:join', seatIndex: 0, name: c.name }); await sleep(100); }
const people = () => c2.state?.seats.filter((x) => x && ['Ana', 'Ben', 'Cem', 'Dia', 'Eli', 'Fin', 'Gus'].includes(x.name)).length ?? 0;
await c2.until(() => people() === 6, 60000);
check(people() === 6, `six people seated at B (${people()}), server seats made room`);
check(more[4].errors.includes('TABLE_FULL') || people() === 6 && !c2.state.seats.some((x) => x?.name === 'Gus'), 'the seventh person is refused');

// Network drop: Ben's socket closes, his chair frees after the hand, then everyone leaves -> table sleeps.
c2.ws.close();
await c1b.until((c) => !c.state?.seats.some((x) => x?.name === 'Ben'), 120000);
check(!c1b.state?.seats.some((x) => x?.name === 'Ben'), 'a dropped socket frees the chair after the running hand');
for (const c of [c1b, ...more]) c.ws.close();
await sleep(1500);
const back = await watch('192.0.2.13');
check(back.status === 200, `directory still answers after everyone left (${back.body?.roomCode})`);

console.log(fails.length ? `\n${fails.length} FAILED` : '\nall local casual hop checks passed');
process.exit(fails.length ? 1 : 0);
