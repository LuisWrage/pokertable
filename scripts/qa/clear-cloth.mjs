/**
 * Pot, pot chips, bets, cards and the dealer puck stand apart on the cloth: everybody has a bet in front of them, chips of
 * the street before lie in the middle, and the button goes once around the table. With small bets and with amounts in
 * millions, for every number of players.
 *   node scripts/qa/clear-cloth.mjs [WxH,...] [seats,...] [tag]
 */
import { launch, openPage, MockRoom, BASE, settle, shot } from './harness.mjs';

const sizes = (process.argv[2] ?? '360x640,393x660,393x852,768x1024,734x343,852x393,1440x900').split(',').map((s) => s.split('x').map(Number));
const seatCounts = (process.argv[3] ?? '2,3,4,5,6,7,8,9').split(',').map(Number);
const tag = process.argv[4] ?? 'clear-cloth';
/** Free cloth between two things of different kind or owner (share of the stage width, at least 1px). The puck may lie close
    to the cards of its own player, not on them. */
const AIR = 0.002;
const TABLES = {
  small: { stack: 1000, sb: 5, bb: 10, raise: 135, bets: [40, 40, 120, 65, 40, 90, 200, 40, 75] },
  millions: { stack: 9_000_000, sb: 5000, bb: 10000, raise: 135000, bets: [1140000, 640000, 1250000, 310000, 480000, 1250000, 90000, 820000, 55000] },
};

/** What lies on the cloth, with the name of its owner: corners, and how far it reaches around them (a chip is one point and its radius). */
const LOOK = () => {
  const CARD = 196 / 140;
  const stage = document.querySelector('.kyoto-stage.is-portrait, .kyoto-stage');
  const things = [];
  const seen = (el) => { for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) < 0.3) return false; } return true; };
  /** Cards lie at an angle: the box around them is larger than they are. */
  const turned = (el) => { let a = 0; for (let e = el; e && e !== stage; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.rotate !== 'none') a += parseFloat(cs.rotate); if (cs.transform !== 'none') { const m = new DOMMatrix(cs.transform); a += (Math.atan2(m.b, m.a) * 180) / Math.PI; } } return (a * Math.PI) / 180; };
  const put = (el, of, round, box = el.getBoundingClientRect(), angle = 0) => {
    if (box.width < 2 || !seen(el)) return;
    const [x, y] = [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
    if (round) return void things.push({ of, chips: true, at: [[x, y]], reach: box.width / 2 });
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const w = angle ? box.width / (cos + CARD * Math.abs(sin)) : box.width;
    const h = angle ? w * CARD : box.bottom - box.top;
    things.push({ of, reach: 0, at: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [x + (i * w * cos - j * h * sin) / 2, y + (i * w * sin + j * h * cos) / 2]) });
  };
  /** The digits themselves: the line around them is higher than what is seen. */
  const words = (el, of) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const b = range.getBoundingClientRect();
    const size = Math.max(...[el, ...el.querySelectorAll('*')].map((x) => parseFloat(getComputedStyle(x).fontSize)));
    const middle = (b.top + b.bottom) / 2;
    put(el, of, false, { left: b.left, right: b.right, width: b.width, top: middle - size * 0.36, bottom: middle + size * 0.36 });
  };
  for (const at of stage.querySelectorAll('[data-bet-seat]')) {
    at.querySelectorAll('.kyoto-chip-disc').forEach((el) => put(el, `bet ${at.dataset.betSeat}`, true));
    at.querySelectorAll('.kyoto-bet-amount').forEach((el) => words(el, `bet ${at.dataset.betSeat}`));
  }
  stage.querySelectorAll('[data-chips="centerPot"] .kyoto-chip-disc').forEach((el) => put(el, 'pot', true));
  stage.querySelectorAll('[data-chips="playerStack"] .kyoto-chip-disc').forEach((el) => put(el, 'stack', true));
  stage.querySelectorAll('[data-qa="pot"]').forEach((el) => words(el, 'pot'));
  stage.querySelectorAll('[data-qa="dealer-puck"]').forEach((el) => put(el, 'puck', true));
  stage.querySelectorAll('.kyoto-card-slot').forEach((el) => put(el, 'board', false));
  for (const at of stage.querySelectorAll('[data-cards-seat]')) at.querySelectorAll('.kyoto-card').forEach((el) => put(el, `cards ${at.dataset.cardsSeat}`, false, undefined, turned(el)));
  stage.querySelectorAll('[data-qa="hero-cards"] .kyoto-card').forEach((el) => put(el, 'own cards', false, undefined, turned(el)));
  stage.querySelectorAll('[data-qa="seat"] .kyoto-seat-body').forEach((el) => put(el, 'stool', true));
  return { stageW: stage.getBoundingClientRect().width, things };
};

/** Free way between two shapes, below zero: they lie on each other (the widest gap over every direction that can be it). */
function gap(a, b) {
  const ways = [];
  for (const { at } of [a, b]) for (let i = 0; i < at.length && at.length > 1; i++) { const [p, q] = [at[i], at[(i + 1) % at.length]]; ways.push([p[1] - q[1], q[0] - p[0]]); }
  for (const p of a.at) for (const q of b.at) ways.push([q[0] - p[0], q[1] - p[1]]);
  let widest = -Infinity;
  for (const [x, y] of ways) {
    const len = Math.hypot(x, y);
    if (!len) continue;
    const on = (at) => at.map((p) => (p[0] * x + p[1] * y) / len);
    const [m, n] = [on(a.at), on(b.at)];
    widest = Math.max(widest, Math.min(...n) - Math.max(...m), Math.min(...m) - Math.max(...n));
  }
  return widest - a.reach - b.reach;
}
/** Only what belongs to the pot, a bet or the button is asked about; stacks, stools and cards have checks of their own. */
const matters = (of) => of === 'pot' || of === 'puck' || of.startsWith('bet');

const fails = [];
const browser = await launch();
for (const [w, h] of sizes) for (const seats of seatCounts) for (const [name, t] of Object.entries(TABLES)) {
  const id = `${seats}max-${w}x${h}-${name}`;
  const room = await new MockRoom({ seats, stack: t.stack, sb: t.sb, bb: t.bb }).init();
  const page = await openPage(browser, { w, h, dpr: 1 });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForSelector('[data-qa="portrait-table"], .kyoto-stage');
  await room.fill(0);
  await room.seatHero(0);
  await room.start();
  await room.play((st, seat) => (st.currentHighBet <= st.config.bigBlind ? ['raise', t.raise] : st.currentHighBet > seat.currentBet ? ['call'] : ['check']), (st) => st.street === 'flop');
  await settle(page, 1500);
  const worst = new Map();
  for (let dealer = 0; dealer < seats; dealer++) {
    room.patch = (st) => ({ ...st, dealerSeatIndex: dealer, potTotal: 135 * 9 * t.sb / 5 * (name === 'small' ? 1 : 5), seats: st.seats.map((s, i) => (s ? { ...s, currentBet: t.bets[i] } : s)) });
    room.resend();
    await settle(page, dealer === 0 ? 1500 : 700);
    const { stageW, things } = await page.evaluate(LOOK);
    if (!things.some((x) => x.of === 'pot' && x.chips)) fails.push(`${id}: no chips in the middle`);
    const air = Math.max(1, stageW * AIR);
    for (let i = 0; i < things.length; i++) for (let j = i + 1; j < things.length; j++) {
      const [a, b] = [things[i], things[j]];
      // The chips of the pot and its number belong together, but do not touch each other.
      const inPot = a.of === 'pot' && b.of === 'pot' && a.chips !== b.chips;
      if (!inPot && (a.of === b.of || !(matters(a.of) || matters(b.of)))) continue;
      const g = gap(a, b);
      const own = [a.of, b.of].includes('puck') && [a.of, b.of].includes(dealer === 0 ? 'own cards' : `cards ${dealer}`);
      if (g >= (own ? 0 : air)) continue;
      const key = [a.of, b.of].map((of) => (of === 'puck' ? `puck of ${dealer}` : of)).join(' / ');
      if (!worst.has(key) || worst.get(key) > g) worst.set(key, g);
    }
    if (dealer === 0 || (dealer === Math.floor(seats / 2) && process.env.QA_ALL)) await shot(page, `${tag}/${id}${dealer ? `-${dealer}` : ''}`);
  }
  const bad = [...worst].map(([key, g]) => `${key} ${g.toFixed(1)}px`);
  console.log(`${bad.length ? 'FAIL' : 'ok  '} ${id}${bad.length ? `: ${bad.join(', ')}` : ''}`);
  fails.push(...bad.map((x) => `${id}: ${x}`));
  await page.context().close();
}
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nAll clear');
process.exit(fails.length ? 1 : 0);
