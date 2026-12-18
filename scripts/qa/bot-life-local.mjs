// Local check of livelier bots (wrangler dev, local Durable Objects): one person plays check/fold at a public
// casual table, sends an emote every 25 s, and we count bot emotes, replies, tomatoes and shown cards.
//   npx wrangler dev --local --config wrangler.matchmaking-local.jsonc --port 8787
//   NO_PROXY=localhost MINUTES=4 node scripts/qa/bot-life-local.mjs
const BASE = process.env.BASE ?? 'http://localhost:8787';
const MINUTES = Number(process.env.MINUTES ?? 4);
const code = `CASUAL-L${Date.now().toString(36).toUpperCase().slice(-7)}`;
const ws = new WebSocket(`${BASE.replace('http', 'ws')}/parties/main/${code}`);
let state = null, me = null, joined = false, myEmotes = 0;
const foldWins = new Set();
const log = { botEmotes: 0, repliesWithin5s: 0, tomatoes: 0, botTomatoes: 0, shows: 0, hands: new Set(), emojis: {} };
let lastMine = -1e9;
const shownSeen = new Set();
ws.onmessage = (ev) => {
  const m = JSON.parse(String(ev.data));
  if (m.type === 'session:auth') me = m.playerId;
  if (m.type === 'emoji:broadcast' && m.playerId !== me) {
    log.botEmotes++; log.emojis[m.emojiId] = (log.emojis[m.emojiId] ?? 0) + 1;
    if (Date.now() - lastMine < 5000) log.repliesWithin5s++;
  }
  if (m.type === 'table:tomatoThrown') { log.tomatoes++; if (state?.seats[m.fromSeatIndex]?.playerId !== me) log.botTomatoes++; }
  if (m.type !== 'state:sync') return;
  state = m.state;
  if (state.handId) log.hands.add(state.handId);
  const l = state.lastHandLog;
  if (l && l.winners.length === 1 && !l.revealedHands?.length && l.winners[0].playerId !== me) foldWins.add(l.handId);
  for (const s of state.seats) if (s && s.playerId !== me && s.shownCardIndices?.length && !shownSeen.has(state.handId + s.playerId)) {
    shownSeen.add(state.handId + s.playerId);
    const l = state.lastHandLog;
    // Showdowns open cards anyway; count only a fold-win winner who chose to show.
    if (!(l && l.handId === state.handId && l.winners.length === 1 && l.winners[0].playerId === s.playerId && !l.revealedHands?.some((r) => r.playerId !== s.playerId))) continue;
    log.shows++;
    console.log(`show: ${s.name} ${JSON.stringify(s.holeCards)} board ${state.board.join(' ')}`);
  }
  if (!joined) {
    const free = state.seats.findIndex((s) => !s);
    if (free >= 0) { joined = true; ws.send(JSON.stringify({ type: 'seat:join', seatIndex: free, name: 'QA' })); }
  }
  const mine = state.seats.find((s) => s?.playerId === me);
  if (mine && state.activeSeatIndex === mine.seatIndex) {
    const action = mine.currentBet >= state.currentHighBet ? 'check' : 'fold';
    setTimeout(() => ws.send(JSON.stringify({ type: 'game:action', handId: state.handId, actionSeq: state.actionSeq, action })), 300);
  }
};
await new Promise((r) => { ws.onopen = r; });
const emotes = ['laugh', 'clap', 'cool', 'sweat', 'thinking'];
const timer = setInterval(() => { lastMine = Date.now(); ws.send(JSON.stringify({ type: 'emoji:send', emojiId: emotes[myEmotes++ % emotes.length] })); }, 25_000);
await new Promise((r) => setTimeout(r, MINUTES * 60_000));
clearInterval(timer);
ws.close();
console.log(JSON.stringify({ code, minutes: MINUTES, hands: log.hands.size, botFoldWins: foldWins.size, myEmotes, ...log, hands_: undefined }, (k, v) => (v instanceof Set ? v.size : v)));
process.exit(0);
