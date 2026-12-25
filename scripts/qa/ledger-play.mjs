// Plays `hands` Competitive hands at a table of the matchmaker against the local sims (npm run dev only), then exits.
//   NO_PROXY=localhost node scripts/qa/ledger-play.mjs [hands] [name]
import { signIn, someone } from './local-account.mjs';

const BASE = process.env.QA_BASE ?? 'http://localhost:5173';
const [handsArg, name = 'Ledger'] = process.argv.slice(2);
const want = Number(handsArg ?? 5);
const Cookie = await signIn(BASE, someone());
const held = await fetch(`${BASE}/api/match/request`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Cookie },
  body: JSON.stringify({ playerId: `ledger_${someone()}`, pool: 'practice', tier: 'basalt', rating: 0, preference: 'fresh' }),
}).then((r) => r.json());
const room = held.roomCode;
const ws = new WebSocket(`${BASE.replace('http', 'ws')}/parties/main/${room}`, { headers: { Cookie } });
let me = null; const seen = new Set(); const errors = [];
const done = new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`timeout after ${seen.size} hands; errors ${errors.join(',')}`)), 30_000 + want * 20_000);
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === 'session:auth') me = m.playerId;
    if (m.type === 'error') errors.push(m.code);
    if (m.type !== 'state:sync') return;
    const s = m.state;
    if (s.settlementError) { clearTimeout(timer); reject(new Error(`table halted: ${s.settlementError}`)); return; }
    if (s.handId) seen.add(s.handId);
    if (seen.size > want && (s.street === 'waiting' || s.street === 'preflop')) { clearTimeout(timer); resolve(); return; }
    const seat = s.seats.find((x) => x && x.playerId === me);
    if (seat && s.activeSeatIndex === seat.seatIndex && !['showdown', 'waiting'].includes(s.street)) {
      const action = seat.currentBet >= s.currentHighBet ? 'check' : 'fold';
      ws.send(JSON.stringify({ type: 'game:action', handId: s.handId, actionSeq: s.actionSeq, action }));
    }
  };
});
await new Promise((r) => (ws.onopen = r));
ws.send(JSON.stringify({ type: 'seat:join', seatIndex: 0, name, competitive: { buyIn: 1500, strikesInLast24h: 0, currentRp: 0 }, matchReservationId: held.reservationId }));
try {
  await done;
  console.log(`played ${seen.size - 1} complete hands in ${room}`);
  ws.close();
  process.exit(0);
} catch (err) {
  console.log(`FAIL ${err.message}`);
  process.exit(1);
}
