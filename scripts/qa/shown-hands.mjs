/**
 * Everybody all-in with different stacks: every hand lies open on the felt beside a long pot line while the board runs
 * out. From the moment a hand has landed until the pot is paid it may not cover the pot line, the board or another
 * hand, and not touch a stool. The dealer puck has moved aside: no card lies on it.
 *   node scripts/qa/shown-hands.mjs <WxH,...> [seats,...] [tag]
 */
import { launch, openPage, MockRoom, BASE, riggedDeck, shot } from './harness.mjs';

const sizes = (process.argv[2] ?? '393x852,667x375,844x390,768x1024,1024x768,1366x768').split(',').map((s) => s.split('x').map(Number));
const counts = (process.argv[3] ?? '2,3,4,5,6,7,8,9').split(',').map(Number);
const tag = process.argv[4] ?? 'shown-hands';
const HOLES = [['AC', 'KD'], ['8H', '8C'], ['KS', 'TD'], ['5C', '6C'], ['AH', '3H'], ['QS', 'JD'], ['9S', 'TS'], ['4H', '4S']];
const STACKS = [1250000, 90000, 1140000, 310000, 640000, 55000, 1250000, 480000, 820000];
const shove = (st, seat) => (st.currentHighBet >= seat.stack + seat.currentBet ? ['call'] : ['allin']);

/** Runs in the page: looks every 150ms and keeps every overlap of a hand that has landed. */
const WATCH = () => {
  const box = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, r: r.right, b: r.bottom }; };
  // A thrown card lies turned: its true four sides count, not the upright box around them. c = middle, u and v = half sides.
  const card = (el) => {
    let m = new DOMMatrix();
    for (let e = el; e; e = e.parentElement) {
      const { transform, rotate, scale } = getComputedStyle(e);
      const own = new DOMMatrix();
      if (rotate !== 'none') own.rotateSelf(parseFloat(rotate));
      if (scale !== 'none') own.scaleSelf(...scale.split(' ').map(Number));
      if (transform !== 'none') own.multiplySelf(new DOMMatrix(transform));
      m = own.multiply(m);
    }
    const b = box(el);
    const [w, h] = [el.offsetWidth / 2, el.offsetHeight / 2];
    return { c: [(b.x + b.r) / 2, (b.y + b.b) / 2], u: [m.a * w, m.b * w], v: [m.c * h, m.d * h] };
  };
  const upright = (b) => ({ c: [(b.x + b.r) / 2, (b.y + b.b) / 2], u: [(b.r - b.x) / 2, 0], v: [0, (b.b - b.y) / 2] });
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  // Overlap of two turned boxes in px along the direction in which they overlap least.
  const press = (a, b) => Math.min(...[a.u, a.v, b.u, b.v].map((side) => {
    const n = side.map((x) => x / Math.hypot(...side));
    return [a, b].flatMap((q) => [q.u, q.v]).reduce((sum, half) => sum + Math.abs(dot(half, n)), 0) - Math.abs(dot([a.c[0] - b.c[0], a.c[1] - b.c[1]], n));
  }));
  // How far a round thing reaches into a turned box.
  const dent = ([x, y, r], q) => r - Math.hypot(...[q.u, q.v].map((half) => {
    const len = Math.hypot(...half);
    return Math.max(0, Math.abs(dot([x - q.c[0], y - q.c[1]], half)) / len - len);
  }));
  const words = (el) => { const g = document.createRange(); g.selectNodeContents(el); return box(g); };
  const seen = new Map();
  const found = {};
  const note = (what, px) => { if (px > 1) found[what] = Math.max(found[what] ?? 0, Math.round(px)); };
  window.__watch = { found, hands: 0, pot: 0, line: '' };
  setInterval(() => {
    const now = performance.now();
    const lying = [];
    // Wide tables throw every hand; upright the others open in front of their stool and the own one is tossed up.
    for (const el of document.querySelectorAll('[data-qa="table-show"], .m-opp-cards.is-shown, [data-qa="hero-cards"]:has(.is-tossed)')) {
      if (!seen.has(el)) seen.set(el, now);
      if (now - seen.get(el) > 1300) lying.push({ name: [...el.querySelectorAll('img[alt]')].map((i) => i.alt).filter(Boolean).join('/'), cards: [...el.querySelectorAll('.kyoto-pcard')].map(card) });
    }
    const puck = document.querySelector('[data-qa="dealer-puck"]');
    const round = (el) => { const b = box(el); return [(b.x + b.r) / 2, (b.y + b.b) / 2, (b.r - b.x) / 2]; };
    if (puck) for (const hand of lying) for (const c of hand.cards) note(`${hand.name} covers the dealer puck`, dent(round(puck), c));
    const pot = document.querySelector('[data-qa="pot"]');
    if (!lying.length || !pot) return;
    window.__watch.hands = Math.max(window.__watch.hands, lying.length);
    const line = [...pot.children].filter((e) => !e.classList.contains('kyoto-pot-glint') && e.getClientRects().length);
    const stage = document.querySelector('.kyoto-stage').getBoundingClientRect();
    const reach = Math.max(...line.map(words).flatMap((w) => [w.r - stage.left - stage.width / 2, stage.left + stage.width / 2 - w.x])) / stage.width * 100;
    if (reach > window.__watch.pot) Object.assign(window.__watch, { pot: Number(reach.toFixed(1)), line: line.map((e) => e.textContent).join(' ') });
    const board = [...document.querySelectorAll('.kyoto-card-slot')].map(box); // the places: a card on its way may fly over a hand
    const stools = [...document.querySelectorAll('[data-qa="seat"] .kyoto-seat-body')].map(round);
    lying.forEach((hand, i) => {
      for (const c of hand.cards) {
        for (const w of line.map(words)) note(`${hand.name} covers the pot line`, press(c, upright(w)));
        for (const b of board) note(`${hand.name} covers the board`, press(c, upright(b)));
        for (const s of stools) note(`${hand.name} touches a stool`, dent(s, c));
      }
      for (const other of lying.slice(i + 1)) note(`${hand.name} lies on ${other.name}`, Math.max(...hand.cards.flatMap((x) => other.cards.map((y) => press(x, y)))));
    });
  }, 150);
};

const browser = await launch();
const fails = [];
async function look([w, h], seats) {
  const room = await new MockRoom({
    seats, sb: 5000, bb: 10000, stack: 1250000,
    decks: [riggedDeck([...HOLES.slice(0, seats - 1), ['7D', '7S']], ['7H', '9C', '4D', '2S', '7C'])],
    timings: { showdownHoldMs: 60000, showWindowMs: 60000 },
  }).init();
  const page = await openPage(browser, { w, h, ...(Math.min(w, h) < 600 ? { touch: true } : {}) });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await room.seatHero(0);
  await room.fill(0);
  room.table.debugServerState().seats.forEach((s, i) => { s.stack = STACKS[i]; });
  await page.evaluate(WATCH);
  await room.start();
  await room.runTo(0, shove);
  const st = room.state();
  await room.table.handleMessage(room.pageConnId, { type: 'game:action', handId: st.handId, actionSeq: st.actionSeq, action: st.currentHighBet >= STACKS[0] ? 'call' : 'allin' });
  await room.runTo(-1, shove);
  await page.waitForFunction((n) => window.__watch.hands >= n, seats, { timeout: 12000 }).catch(() => {});
  await shot(page, `${tag}/${seats}-${w}x${h}`);
  await page.waitForFunction(() => window.__watch.hands && !document.querySelector('[data-qa="pot"]'), null, { timeout: 12000 }).catch(() => {});
  const m = await page.evaluate(() => window.__watch);
  const out = Object.entries(m.found).map(([what, px]) => `${what} (${px}px)`);
  if (m.hands !== seats) out.push(`only ${m.hands} of ${seats} hands on the felt beside the pot`);
  console.log(`${out.length ? 'FAIL' : 'ok  '} ${w}x${h} ${seats} seats, pot line "${m.line}" reaches ${m.pot}%${out.map((o) => `\n     ${o}`).join('')}`);
  if (out.length) fails.push(`${w}x${h}/${seats}`);
  await page.close();
  room.table.dispose?.();
}
const jobs = sizes.flatMap((size) => counts.map((n) => [size, n]));
await Promise.all(Array.from({ length: 4 }, async () => { for (let job = jobs.shift(); job; job = jobs.shift()) await look(...job); }));
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok');
process.exit(fails.length ? 1 : 0);
