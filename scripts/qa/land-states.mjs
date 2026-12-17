// Landscape column states: own turn, quick sizes open, pre-actions (waiting), spectator. Screenshots only.
import { launch, heroTurnScene, shot, settle, defaultPolicy } from './harness.mjs';
const sizes = (process.argv[2] ?? '852x393').split(',').map((s) => s.split('x').map(Number));
const seats = Number(process.argv[3] ?? 9);
const tag = process.argv[4] ?? 'wip';
const fails = [];
const browser = await launch();
for (const [w, h] of sizes) {
  const { page, room } = await heroTurnScene(browser, { w, h, seats, dpr: 2 });
  await shot(page, `${tag}/land-${seats}max-${w}x${h}-turn`);
  const more = page.locator('[data-qa="col-more"]');
  if (await more.isVisible().catch(() => false)) {
    await more.tap();
    await settle(page, 300);
    await shot(page, `${tag}/land-${seats}max-${w}x${h}-quick`);
    await page.locator('[data-qa="col-presets"] button').nth(1).tap();
    await settle(page, 300);
    await shot(page, `${tag}/land-${seats}max-${w}x${h}-picked`);
  }
  // Hero calls; the hand goes on and the hero waits (pre-actions).
  await page.locator('.kyoto-btn-call, [data-action="call"]').first().tap();
  await settle(page, 900);
  await shot(page, `${tag}/land-${seats}max-${w}x${h}-wait`);
  console.log(w, h, 'sent', JSON.stringify(room.actions()), page.errors.slice(0, 3));
  if (page.errors.length) fails.push(`${w}x${h}: ${page.errors[0]}`);
  await page.context().close();
}
await browser.close();
// Screenshots only; a page error still fails the run.
if (fails.length) console.log(`FAILED ${fails.join(' | ')}`);
process.exit(fails.length ? 1 : 0);
