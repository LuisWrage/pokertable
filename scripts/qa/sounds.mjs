/**
 * Sounds belong to game events, once each: a rotation, the BB toggle, opening the menu or a resend of the same
 * table state must not replay an action, deal or win sound.
 *   node scripts/qa/sounds.mjs [WxH]
 */
import { launch, heroTurnScene, settle } from './harness.mjs';

const [w, h] = (process.argv[2] ?? '393x852').split('x').map(Number);
const fails = [];
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };
const browser = await launch();
const { room, page } = await heroTurnScene(browser, { w, h, seats: 6, dpr: 1 });
await page.evaluate(async () => {
  const m = await import('/src/audio/soundEngine.ts');
  window.__snd = [];
  const orig = m.soundEngine.play.bind(m.soundEngine);
  m.soundEngine.play = (name, opts) => { window.__snd.push(name); return orig(name, opts); };
});
const take = () => page.evaluate(() => window.__snd.splice(0));
const GAME = /deal|card|chip|bet|call|raise|fold|check|win|pot|allin|turn/i;
await settle(page, 600);
await take();
await page.setViewportSize({ width: h, height: w });
await settle(page, 1200);
let s = await take();
check(s.filter((n) => GAME.test(n)).length === 0, `rotation plays no game sound (${s.join(',') || 'silent'})`);
await page.setViewportSize({ width: w, height: h });
await settle(page, 1200);
s = await take();
check(s.filter((n) => GAME.test(n)).length === 0, `rotation back plays no game sound (${s.join(',') || 'silent'})`);
room.resend();
await settle(page, 700);
s = await take();
check(s.length === 0, `the same table state sent again is silent (${s.join(',') || 'silent'})`);
const bb = page.locator('[data-qa="bb-toggle"]').first();
if (await bb.isVisible().catch(() => false)) {
  await bb.tap();
  await settle(page, 600);
  s = await take();
  check(s.filter((n) => GAME.test(n)).length === 0, `BB toggle plays no game sound (${s.join(',') || 'silent'})`);
}
const menu = page.locator('[data-qa="menu"]').first();
if (await menu.isVisible().catch(() => false)) {
  await menu.tap();
  await settle(page, 800);
  s = await take();
  check(s.filter((n) => GAME.test(n)).length === 0, `opening the menu plays no game sound (${s.join(',') || 'silent'})`);
  await page.keyboard.press('Escape');
  await settle(page, 500);
  await take();
}
// One real event: the own fold sounds exactly once.
await page.locator('[data-action="fold"]').first().tap();
await settle(page, 1200);
s = await take();
const folds = s.filter((n) => /fold/i.test(n));
check(folds.length === 1, `the own fold sounds once (${s.join(',')})`);
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall sound checks passed');
process.exit(fails.length ? 1 : 0);
