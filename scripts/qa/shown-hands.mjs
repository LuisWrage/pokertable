/**
 * Everybody all-in with different stacks: every hand lies open on the felt beside a long pot line while the board runs
 * out. From the moment a hand has landed until the pot is paid it may not cover the pot line, the board or another
 * hand, and not touch a stool.
 *   node scripts/qa/shown-hands.mjs <WxH,...> [seats,...] [tag]
 */
import { launch, openPage, MockRoom, BASE, riggedDeck, shot } from './harness.mjs';

const sizes = (process.argv[2] ?? '667x375,844x390,1024x768,1366x768').split(',').map((s) => s.split('x').map(Number));
const counts = (process.argv[3] ?? '2,3,4,5,6,7,8,9').split(',').map(Number);
const tag = process.argv[4] ?? 'shown-hands';
const HOLES = [['AC', 'KD'], ['8H', '8C'], ['KS', 'TD'], ['5C', '6C'], ['AH', '3H'], ['QS', 'JD'], ['9S', 'TS'], ['4H', '4S']];
const STACKS = [1250000, 90000, 1140000, 310000, 640000, 55000, 1250000, 480000, 820000];
const shove = (st, seat) => (st.currentHighBet >= seat.stack + seat.currentBet ? ['call'] : ['allin']);

/** Runs in the page: looks every 150ms and keeps every overlap of a hand that has landed. */
const WATCH = () => {
  const box = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, r: r.right, b: r.bottom }; };
  // Overlap of two boxes in px, in their thinner direction.
  const over = (a, b) => Math.min(Math.min(a.r, b.r) - Math.max(a.x, b.x), Math.min(a.b, b.b) - Math.max(a.y, b.y));
  const words = (el) => { const g = document.createRange(); g.selectNodeContents(el); return box(g); };
  const seen = new Map();
  const found = {};
  const note = (what, px) => { if (px > 1) found[what] = Math.max(found[what] ?? 0, Math.round(px)); };
  window.__watch = { found, hands: 0, pot: 0, line: '' };
  setInterval(() => {
    const now = performance.now();
    const lying = [];
    for (const el of document.querySelectorAll('[data-qa="table-show"]')) {
      if (!seen.has(el)) seen.set(el, now);
      if (now - seen.get(el) > 1300) lying.push({ name: [...el.querySelectorAll('img[alt]')].map((i) => i.alt).filter(Boolean).join('/'), cards: [...el.querySelectorAll('.kyoto-throw-card')].map(box) });
    }
    const pot = document.querySelector('[data-qa="pot"]');
    if (!lying.length || !pot) return;
    window.__watch.hands = Math.max(window.__watch.hands, lying.length);
    const line = [...pot.children].filter((e) => !e.classList.contains('kyoto-pot-glint') && e.getClientRects().length);
    const stage = document.querySelector('.kyoto-stage').getBoundingClientRect();
    const reach = Math.max(...line.map(words).flatMap((w) => [w.r - stage.left - stage.width / 2, stage.left + stage.width / 2 - w.x])) / stage.width * 100;
    if (reach > window.__watch.pot) Object.assign(window.__watch, { pot: Number(reach.toFixed(1)), line: line.map((e) => e.textContent).join(' ') });
    const board = [...document.querySelectorAll('.kyoto-card-slot')].map(box); // the places: a card on its way may fly over a hand
    const stools = [...document.querySelectorAll('[data-qa="seat"] .kyoto-seat-body')].map(box);
    lying.forEach((hand, i) => {
      for (const c of hand.cards) {
        for (const w of line.map(words)) note(`${hand.name} covers the pot line`, over(c, w));
        for (const b of board) note(`${hand.name} covers the board`, over(c, b));
        for (const s of stools) {
          const [cx, cy, r] = [(s.x + s.r) / 2, (s.y + s.b) / 2, (s.r - s.x) / 2];
          note(`${hand.name} touches a stool`, r - Math.hypot(Math.max(c.x - cx, 0, cx - c.r), Math.max(c.y - cy, 0, cy - c.b)));
        }
      }
      for (const other of lying.slice(i + 1)) note(`${hand.name} lies on ${other.name}`, Math.max(...hand.cards.flatMap((x) => other.cards.map((y) => over(x, y)))));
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
