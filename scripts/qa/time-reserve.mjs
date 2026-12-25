/**
 * The time reserve in the last seconds of the own turn: it stands clear of everything, gives half a minute, and is gone.
 *   node scripts/qa/time-reserve.mjs [WxH …]
 */
import { heroTurnScene, launch, measure, settle, shot } from './harness.mjs';

const sizes = process.argv.slice(2).length ? process.argv.slice(2) : ['393x852', '360x640', '844x390', '1366x768', '1440x900'];
const browser = await launch();
const results = await Promise.all(sizes.map(async (size) => {
  const [w, h] = size.split('x').map(Number);
  const { page } = await heroTurnScene(browser, { w, h, room: { timer: 12, frozen: false } });
  const button = page.locator('[data-qa="more-time"]');
  await button.waitFor({ timeout: 9000 });
  await settle(page, 300);
  await shot(page, `time-reserve/${size}`);
  const { problems } = await measure(page, { minTarget: w <= 1024 ? 44 : 28 });
  const box = await button.boundingBox();
  const seats = await page.locator('[data-qa="seat"]').evaluateAll((all) => all.map((s) => s.getBoundingClientRect().toJSON()));
  const touches = seats.some((s) => box.x < s.right && s.left < box.x + box.width && box.y < s.bottom && s.top < box.y + box.height);
  await button.click();
  await page.waitForTimeout(400);
  const seconds = Number(/(\d+)\s?s/.exec(await page.locator('[data-qa="seat"].is-hero').innerText())?.[1]);
  const ok = !touches && !problems.length && seconds > 30 && (await button.count()) === 0;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${size}: ${seconds} s left${touches ? ', touches a stool' : ''} ${problems.slice(0, 2).map((p) => JSON.stringify(p)).join(' ')}`);
  return ok;
}));
await browser.close();
process.exit(results.every(Boolean) ? 0 : 1);
