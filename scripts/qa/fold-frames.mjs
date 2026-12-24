/**
 * Fold of the own hand, frame by frame: start, quarter, half, three quarters, end, after the landing, after a
 * rotation and back; the private peek in every layout.
 *   node scripts/qa/fold-frames.mjs [WxH] [seats] [reduce]
 */
import { launch, heroTurnScene, settle, shot, measure } from './harness.mjs';

const [w, h] = (process.argv[2] ?? '402x874').split('x').map(Number);
const seats = Number(process.argv[3] ?? 9);
const reduce = process.argv[4] === 'reduce';
const tag = `fold/${seats}max-${w}x${h}${reduce ? '-reduce' : ''}`;
const fails = [];
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) fails.push(msg);
};
const browser = await launch();
const { room, page } = await heroTurnScene(browser, { w, h, seats, dpr: 2, reducedMotion: reduce ? 'reduce' : 'no-preference' });
const backs = () => page.evaluate(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2; };
  const srcs = new Set();
  for (const img of document.querySelectorAll('img.kyoto-card-back, img.lc-card-back')) if (vis(img)) srcs.add(new URL(img.src).pathname);
  return [...srcs];
});
const heroState = () => page.evaluate(() => {
  const q = (s) => document.querySelectorAll(s).length;
  const faceUp = [...document.querySelectorAll('[data-qa="hero-cards"] img.kyoto-card:not(.kyoto-card-back), .kyoto-muck img.kyoto-card:not(.kyoto-card-back)')];
  // A face counts as visible when it is not turned away (its 3D parent is flipped by rotateY 180 when covered).
  const shown = faceUp.filter((img) => {
    let el = img;
    let flipped = false;
    while (el && !el.classList.contains('kyoto-stage')) {
      const m = new DOMMatrix(getComputedStyle(el).transform);
      if (m.m11 < 0) flipped = !flipped;
      el = el.parentElement;
    }
    const r = img.getBoundingClientRect();
    return !flipped && r.width > 2;
  }).length;
  const alts = faceUp.map((i) => i.alt).filter(Boolean);
  return { throwEl: q('.m-hero-throw'), muck: q('[data-qa="hero-muck"]'), shown, alts };
});

await page.locator('[data-action="fold"]').first().tap();
const t0 = Date.now();
const marks = reduce ? [0, 120, 400] : [0, 115, 230, 345, 460, 620, 1100];
const states = [];
for (const ms of marks) {
  const wait = ms - (Date.now() - t0);
  if (wait > 0) await page.waitForTimeout(wait);
  await shot(page, `${tag}-t${String(ms).padStart(4, '0')}`);
  states.push({ ms, ...(await heroState()) });
}
console.log(states.map((s) => `t${s.ms}: throw=${s.throwEl} muck=${s.muck} faces=${s.shown}`).join('\n'));
check(states.every((s) => s.throwEl + s.muck > 0), 'no empty frame: the pair or the pile is in the DOM at every sample');
await settle(page, 600);
const landed = await heroState();
check(landed.muck === 1 && landed.throwEl === 0, `landed: one pile, no leftover throw (${JSON.stringify(landed)})`);
check(landed.shown === 0 && landed.alts.length === 0, `landed: no face visible and no card value announced (${JSON.stringify(landed)})`);
check(room.actions().length === 1, 'exactly one game action');
let m = await measure(page);
check(m.problems.length === 0, `landed scene measures clean ${m.problems.join(' | ')}`);
const rectOf = (sel) => page.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }, sel);
const pileHits = () => page.evaluate(() => {
  const cards = [...document.querySelectorAll('.kyoto-muck .kyoto-muck-card')].map((e) => e.getBoundingClientRect());
  if (!cards.length) return ['no pile'];
  const box = { l: Math.min(...cards.map((r) => r.left)), t: Math.min(...cards.map((r) => r.top)), r: Math.max(...cards.map((r) => r.right)), b: Math.max(...cards.map((r) => r.bottom)) };
  const out = [];
  const others = '.kyoto-bet-amount, .kyoto-bet-chips, .m-bet, [data-qa="pot"], [data-qa="dealer-puck"], .kyoto-card-slot, .m-opp-cards, .pt-cards:not(.pt-cards--hero), [data-qa="hand-readout"]';
  for (const el of document.querySelectorAll(others)) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    if (r.left < box.r && box.l < r.right && r.top < box.b && box.t < r.bottom) out.push(`${el.getAttribute('data-qa') || el.className.toString().split(' ')[0]}@${Math.round(r.left)},${Math.round(r.top)}`);
  }
  return out;
});
let hits = await pileHits();
check(hits.length === 0, `the pile lies free of bets, pot, board, dealer and hands ${hits.join(' ')}`);
await shot(page, `${tag}-landed`);

// peek
await page.locator('[data-qa="hero-muck"]').tap();
await settle(page, 600);
let peek = await heroState();
check(peek.shown === 2, `tap on the pile shows both own cards (${peek.shown})`);
await shot(page, `${tag}-peek`);

// rotate with the peek open: covered again, pile still there, no throw, no action
await page.setViewportSize({ width: h, height: w });
await settle(page, 300);
await shot(page, `${tag}-rot-0300`);
const mid = await heroState();
await settle(page, 900);
const rot = await heroState();
check(rot.muck === 1, `after the rotation the pile lies there (${JSON.stringify(rot)})`);
check(mid.shown === 0 && rot.shown === 0, 'after the rotation the open peek is covered again');
check(rot.throwEl === 0 && (await page.locator('.kyoto-fold-throw').count()) === 0, 'no second throw after the rotation');
hits = await pileHits();
check(hits.length === 0, `rotated: the pile lies free ${hits.join(' ')}`);
await shot(page, `${tag}-rotated`);
await page.locator('[data-qa="hero-muck"]').tap();
await settle(page, 600);
check((await heroState()).shown === 2, 'rotated: the peek works');
await shot(page, `${tag}-rotated-peek`);

// and back
await page.setViewportSize({ width: w, height: h });
await settle(page, 1000);
const back = await heroState();
check(back.muck === 1 && back.shown === 0 && back.throwEl === 0, `rotated back: pile there, covered, no throw (${JSON.stringify(back)})`);
await shot(page, `${tag}-back`);

// Safari on the iPhone reports the click after a finger tap as pointerType 'mouse'; the tap still opens and closes the peek
await page.evaluate(() => {
  const { get } = Object.getOwnPropertyDescriptor(PointerEvent.prototype, 'pointerType');
  Object.defineProperty(PointerEvent.prototype, 'pointerType', { configurable: true, get() { return this.type === 'click' ? 'mouse' : get.call(this); } });
});
await page.locator('[data-qa="hero-muck"]').tap();
await settle(page, 600);
check((await heroState()).shown === 2, 'iPhone click: a tap on the pile shows both own cards');
await page.locator('[data-qa="hero-muck"]').tap();
await settle(page, 600);
check((await heroState()).shown === 0, 'iPhone click: a second tap covers them again');
check(room.actions().length === 1, 'still exactly one game action');
check((await backs()).length === 1, `one card back motif on the table (${(await backs()).join(', ')})`);
check(page.errors.length === 0, `no page errors ${page.errors.join(' | ')}`);
void rectOf;
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall fold checks passed');
process.exit(fails.length ? 1 : 0);
