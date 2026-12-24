/**
 * The way of the phone table when the sticker row opens and closes, frame by frame: it sets off at once, glides in one
 * direction without a leap, and the sticker button on it keeps its size.
 *   node scripts/qa/sticker-glide.mjs [WxH,...] [seats]
 */
import { launch, openPage, MockRoom, BASE, settle, raiseThenFold } from './harness.mjs';

const sizes = (process.argv[2] ?? '360x640,393x852').split(',').map((s) => s.split('x').map(Number));
const seats = Number(process.argv[3] ?? 6);
/** Largest share of the way within three frames (single frames are not even on a busy computer), longest stand still before it (ms). */
const WINDOW_MS = 50;
const MAX_LEAP = 0.36;
const MAX_WAIT = 100;
const fails = [];
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };

const record = (page) => page.evaluate(() => {
  const stage = document.querySelector('.kyoto-stage.is-portrait');
  const button = document.querySelector('[data-qa="sticker-trigger"]');
  const way = (window.__glide = []);
  let click = null;
  addEventListener('click', (e) => { click = e.timeStamp; }, { once: true, capture: true });
  const frame = (t) => {
    if (click !== null) {
      const m = new DOMMatrixReadOnly(getComputedStyle(stage).transform);
      way.push({ t: t - click, y: m.f + m.a * stage.offsetHeight, size: m.a * Number(getComputedStyle(button).scale) });
    }
    if (click === null || t - click < 900) requestAnimationFrame(frame);
    else window.__glideDone = true;
  };
  window.__glideDone = false;
  requestAnimationFrame(frame);
});

const browser = await launch();
for (const [w, h] of sizes) {
  const room = await new MockRoom({ seats, sb: 50, bb: 100, stack: 10000 }).init();
  const page = await openPage(browser, { w, h, dpr: 2 });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForSelector('[data-qa="portrait-table"]');
  await room.fill(0);
  await room.seatHero(0);
  await room.start();
  await room.runTo(0, raiseThenFold(250));
  await settle(page, 2000);
  for (const what of ['opens', 'closes']) {
    const id = `${w}x${h} row ${what}:`;
    await record(page);
    await page.locator('[data-qa="sticker-trigger"]').tap();
    await page.waitForFunction(() => window.__glideDone);
    const f = await page.evaluate(() => window.__glide);
    const from = f[0].y;
    const all = f.at(-1).y - from;
    const steps = f.slice(1).map((v, i) => (v.y - f[i].y) / all);
    const leap = Math.max(...f.map((v) => ((f.findLast((u) => u.t <= v.t + WINDOW_MS)?.y ?? v.y) - v.y) / all));
    const wait = f.find((v) => (v.y - from) / all > 0.005)?.t ?? Infinity;
    const size = Math.max(...f.map((v) => Math.abs(v.size - 1)));
    check(Math.abs(all) > 30, `${id} the table makes ${Math.abs(all).toFixed(0)}px of room`);
    check(steps.every((d) => d > -0.002), `${id} one direction, never back`);
    check(leap < MAX_LEAP, `${id} no leap (at most ${(leap * 100).toFixed(0)} % of the way in ${WINDOW_MS} ms)`);
    check(wait < MAX_WAIT, `${id} sets off at once (${wait.toFixed(0)} ms)`);
    check(size < 0.01, `${id} the button keeps its size (off by at most ${(size * 100).toFixed(1)} %)`);
  }
  check(page.errors.length === 0, `${w}x${h} no page errors ${page.errors.slice(0, 2)}`);
  await page.context().close();
}
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall sticker glide checks passed');
process.exit(fails.length ? 1 : 0);
