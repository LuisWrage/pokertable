/**
 * An opponent takes the pot at a showdown: the five winning cards carry the red frame and the name of the hand stands
 * above them. Every opponent wins once, against the own hand; `fold` lets the own hand go first, `all` keeps
 * everybody in to the end (then, and on a small phone, the name may be the short one). The name may not lie on a card, a stool, the pot, a bet, the puck, the status line or WIN.
 * It belongs to the hand: at least a quarter of it stands over the winning cards of the board.
 * Odd seats win with the longest name (one of them sits right above the board), even ones with a short one.
 *   node scripts/qa/opponent-wins.mjs <WxH,...> [seats,...] [tag] [fold|all]
 */
import { launch, openPage, MockRoom, BASE, defaultPolicy, riggedDeck, settle, shot } from './harness.mjs';

const sizes = (process.argv[2] ?? '393x852,844x390,1440x900').split(',').map((s) => s.split('x').map(Number));
const counts = (process.argv[3] ?? '2,6,9').split(',').map(Number);
const tag = process.argv[4] ?? 'opponent-wins';
const mode = process.argv[5] ?? 'call';
const BOARD = ['9H', '8H', '7H', 'TS', 'TC'];
const WINS = [{ name: 'Straight Flush', short: 'Str. Flush', hole: ['JH', 'TH'] }, { name: 'Flush', hole: ['AH', '3H'] }];
const FIVE = 5;
const REST = [['3D', '3C'], ['KS', '7D'], ['5C', '6C'], ['AD', 'JS'], ['QS', 'JD'], ['9S', '7S'], ['2C', '4S']];
const HERO = ['KD', 'QC'];

/** What the page shows once the winner is marked. */
const LOOK = () => {
  const box = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
  const seen = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && el.getBoundingClientRect().width > 0;
  const cards = [...document.querySelectorAll('.is-winning-card')].filter(seen);
  const red = getComputedStyle(document.documentElement).getPropertyValue('--bad-face').trim();
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(red.slice(i, i + 2), 16));
  const framed = (c) => getComputedStyle(c.querySelector('.kyoto-pcard-face:not(.is-back)'), '::before').boxShadow.includes(`rgb(${r}, ${g}, ${b})`);
  const name = document.querySelector('[data-qa="winning-hand"]');
  const out = { red: cards.filter(framed).length, lifted: cards.length, name: name?.textContent ?? '', hits: [] };
  if (!name) return out;
  const n = box(name);
  if (n.l < 2 || n.r > innerWidth - 2 || n.t < 2) out.hits.push('edge of the window');
  const won = cards.filter((c) => c.closest('[data-qa^="board"], .kyoto-board')).map(box);
  out.over = won.length ? (Math.min(n.r, Math.max(...won.map((c) => c.r))) - Math.max(n.l, Math.min(...won.map((c) => c.l)))) / (n.r - n.l) : 1;
  const things = {
    'a card': '.kyoto-stage .kyoto-pcard', 'the pot': '[data-qa="pot"], .kyoto-pot-plate', 'a bet': '.kyoto-bet-amount',
    'the status line': '[data-qa="winner-line"]', 'a callout': '[data-qa="seat-callout"]', 'an amount': '[data-qa="win-amount"]', 'the dealer puck': '[data-qa="dealer-puck"]', 'the hand strength': '.kyoto-hand-plate',
  };
  for (const [what, selector] of Object.entries(things)) for (const el of document.querySelectorAll(selector)) {
    if (!seen(el)) continue;
    const b = box(el);
    const px = Math.min(Math.min(n.r, b.r) - Math.max(n.l, b.l), Math.min(n.b, b.b) - Math.max(n.t, b.t));
    if (px > 0.5) out.hits.push(`${what} (${px.toFixed(1)}px)`);
  }
  for (const el of document.querySelectorAll('[data-qa="seat"] .kyoto-seat-body')) {
    const b = box(el);
    const [cx, cy, r] = [(b.l + b.r) / 2, (b.t + b.b) / 2, (b.r - b.l) / 2];
    const px = r - Math.hypot(Math.max(n.l - cx, 0, cx - n.r), Math.max(n.t - cy, 0, cy - n.b));
    if (px > 0.5) out.hits.push(`a stool (${px.toFixed(1)}px)`);
  }
  return out;
};

const browser = await launch();
const fails = [];
async function play([w, h], seats, k) {
  const id = `${seats}-${w}x${h}-seat${k}`;
  const win = WINS[(k + 1) % 2];
  const rest = [...REST];
  // dealt from seat 1 on, the own seat last
  const holes = Array.from({ length: seats - 1 }, (_, i) => (i + 1 === k ? win.hole : rest.shift()));
  const room = await new MockRoom({ seats, decks: [riggedDeck([...holes, HERO], BOARD)], timings: { showdownHoldMs: 60000, showWindowMs: 60000 } }).init();
  const page = await openPage(browser, { w, h, dpr: 2 });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForSelector('.kyoto-stage', { timeout: 15000 });
  await room.fill(0);
  await room.seatHero(0);
  await settle(page, 300);
  await room.start();
  const stays = (i) => i === k || (i === 0 ? mode !== 'fold' : mode === 'all' || (mode === 'fold' && i === (k % (seats - 1)) + 1));
  for (let step = 0; step < 80 && room.state().activeSeatIndex !== null; step++) {
    const st = room.state();
    const seat = st.seats[st.activeSeatIndex];
    const facing = st.currentHighBet > seat.currentBet;
    const [action, amount] = !stays(seat.seatIndex) ? [facing ? 'fold' : 'check'] : seat.seatIndex === k && st.street === 'river' && !facing ? ['bet', 40] : defaultPolicy(st, seat);
    if (seat.seatIndex === 0) await room.table.handleMessage(room.pageConnId, { type: 'game:action', handId: st.handId, actionSeq: st.actionSeq, action, ...(amount ? { amount } : {}) });
    else await room.npcAct(seat.seatIndex, action, amount);
  }
  if (room.state().street !== 'showdown') throw new Error(`${id}: the hand stands at ${room.state().street}, seat ${room.state().activeSeatIndex} to act, ${room.wsCount} connections`);
  await page.waitForSelector('[data-qa="winner"]', { timeout: 20000 });
  const said = [];
  let least = 1;
  for (let i = 0; i < 6; i++) {
    await settle(page, 450);
    const seen = await page.evaluate(LOOK);
    if (i === 1) await shot(page, `${tag}/${id}`);
    // The name comes with the frame and stays; the first look may still catch it on its way.
    if (i === 0) continue;
    if (seen.name !== win.name && !((mode === 'all' || Math.min(w, h) < 380) && seen.name === win.short)) said.push(`the name of the hand reads "${seen.name}"`);
    if (seen.red !== FIVE || seen.lifted !== FIVE) said.push(`${seen.red} cards framed in red, ${seen.lifted} lifted`);
    if (seen.over < 0.25) said.push(`only ${Math.round(seen.over * 100)} % of the name stand over the winning cards`);
    least = Math.min(least, seen.over ?? 1);
    said.push(...seen.hits.map((hit) => `the name lies on ${hit}`));
  }
  said.push(...page.errors);
  const all = [...new Set(said)];
  console.log(`${all.length ? 'FAIL' : 'ok  '} ${id} ${Math.round(least * 100)} % over the cards${all.map((s) => `\n     ${s}`).join('')}`);
  if (all.length) fails.push(id);
  await page.context().close();
  room.table.dispose?.();
}
const jobs = sizes.flatMap((size) => counts.flatMap((n) => Array.from({ length: n - 1 }, (_, i) => [size, n, i + 1])));
await Promise.all(Array.from({ length: 4 }, async () => { for (let job = jobs.shift(); job; job = jobs.shift()) await play(...job); }));
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok');
process.exit(fails.length ? 1 : 0);
