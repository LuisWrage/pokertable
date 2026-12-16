/**
 * Sticker tray on the phone: lies outside the own hand, closes when the own turn starts and never picks a sticker
 * by closing. A tap on a sticker sends exactly that one.
 *   node scripts/qa/sticker.mjs <WxH,...>
 */
import { launch, openPage, MockRoom, BASE, settle, shot, defaultPolicy } from './harness.mjs';

const sizes = (process.argv[2] ?? '360x800,393x852').split(',').map((s) => s.split('x').map(Number));
const fails = [];
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) fails.push(msg);
};
const rect = (page, sel) => page.evaluate((sel) => {
  const el = document.querySelector(sel);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}, sel);
const hit = (a, b) => a && b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const browser = await launch();
for (const [w, h] of sizes) {
  const id = `${w}x${h}`;
  const room = await new MockRoom({ seats: 6 }).init();
  const page = await openPage(browser, { w, h, dpr: 2 });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForSelector('[data-qa="portrait-table"]');
  await room.fill(0);
  await room.seatHero(0);
  await room.start();
  await settle(page, 1500);
  // Opponents are still to act: open the tray while waiting.
  await page.locator('[data-qa="sticker-trigger"]').tap();
  await settle(page, 400);
  const tray = await rect(page, '[data-qa="sticker-tray"]');
  const cards = await rect(page, '[data-qa="hero-cards"]');
  const cardRects = await page.evaluate(() => [...document.querySelectorAll('[data-qa="hero-cards"] .kyoto-card')].map((el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }));
  check(!!tray, `${id} tray opens`);
  check(!!tray && cardRects.length >= 2 && !cardRects.some((c) => hit(tray, c)), `${id} tray lies outside the own hand (tray ${tray && Math.round(tray.y)}..${tray && Math.round(tray.y + tray.h)}, cards from ${cardRects[0] && Math.round(cardRects[0].y)})`);
  check(!!tray && tray.x >= 0 && tray.x + tray.w <= w && tray.y >= 0, `${id} tray inside the screen`);
  const small = await page.evaluate(() => [...document.querySelectorAll('[data-qa="sticker-circle"]')].map((el) => el.getBoundingClientRect()).filter((r) => r.width < 43.5 || r.height < 43.5).length);
  check(small === 0, `${id} every sticker target is at least 44px (${small} smaller)`);
  await shot(page, `sticker/${id}-open`);
  void cards;
  const sentBefore = room.sent.filter((m) => /emoji|sticker|reaction/i.test(m.type)).length;
  // The own turn starts: the tray closes by itself and sends nothing.
  await room.runTo(0, defaultPolicy);
  await settle(page, 900);
  check(!(await page.locator('[data-qa="sticker-tray"]').isVisible().catch(() => false)), `${id} tray closes when the own turn starts`);
  const sentAfter = room.sent.filter((m) => /emoji|sticker|reaction/i.test(m.type)).length;
  check(sentAfter === sentBefore, `${id} closing picks no sticker (${sentAfter - sentBefore} sent)`);
  check(room.actions().length === 0, `${id} no game action from the tray`);
  await shot(page, `sticker/${id}-turn`);
  // On the own turn the tray can be opened on purpose and one tap sends one sticker.
  await page.locator('[data-qa="sticker-trigger"]').tap();
  await settle(page, 300);
  await page.locator('[data-qa="sticker-circle"]').nth(2).tap();
  await settle(page, 500);
  const types = room.sent.map((m) => m.type).filter((t) => /emoji|sticker|reaction/i.test(t));
  check(types.length - sentBefore === 1, `${id} one tap sends one sticker (${types.join(',')})`);
  check(room.actions().length === 0, `${id} the sticker tap is no game action`);
  check(page.errors.length === 0, `${id} no page errors ${page.errors.slice(0, 2)}`);
  await page.context().close();
}
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall sticker checks passed');
process.exit(fails.length ? 1 : 0);
