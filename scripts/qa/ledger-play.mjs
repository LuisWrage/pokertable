// Plays `hands` competitive hands in one room against the local sims (wrangler dev only), then exits.
//   NO_PROXY=localhost node scripts/qa/ledger-play.mjs <ROOM_CODE> <hands> [name]
const BASE = process.env.BASE ?? 'http://localhost:8787';
const [room, handsArg, name = 'Ledger'] = process.argv.slice(2);
const want = Number(handsArg ?? 5);
const ws = new WebSocket(`${BASE.replace('http', 'ws')}/parties/main/${room}`);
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
ws.send(JSON.stringify({ type: 'seat:join', seatIndex: 0, name, competitive: { buyIn: 1500, strikesInLast24h: 0, currentRp: 1200 } }));
try {
  await done;
  console.log(`played ${seen.size - 1} complete hands in ${room}`);
  ws.close();
  process.exit(0);
} catch (err) {
  console.log(`FAIL ${err.message}`);
  process.exit(1);
}
