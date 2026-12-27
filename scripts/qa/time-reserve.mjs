/**
 * The time of the own turn: the bar above the buttons and the arc around the seat always show the same share of it, also
 * when the clock of the device stands still. The time reserve in the last seconds stands clear of everything, gives half
 * a minute, and is gone.
 *   node scripts/qa/time-reserve.mjs [WxH …]
 */
import { heroTurnScene, launch, measure, settle, shot } from './harness.mjs';

const sizes = process.argv.slice(2).length ? process.argv.slice(2) : ['393x852', '360x640', '844x390', '1366x768', '1440x900'];
/** What is left of the turn, once as the bar draws it and once as the arc does (0 to 1). */
const shares = (page) => page.evaluate(() => {
  const bar = document.querySelector('.act-time');
  const arc = document.querySelector('[data-qa="turn-timer-ring"] .kyoto-timer-arc');
  return {
    bar: bar.firstElementChild.getBoundingClientRect().width / bar.getBoundingClientRect().width,
    arc: 1 - Number(arc.getAttribute('stroke-dashoffset')) / Number(arc.getAttribute('stroke-dasharray')),
  };
});
const agree = ({ bar, arc }) => Math.abs(bar - arc) < 0.01;

let together = true;
const browser = await launch();
for (const [w, h] of [[393, 852], [852, 393], [1440, 900]]) {
  const { page, room } = await heroTurnScene(browser, { w, h, room: { timer: 60 } });
  for (const seconds of [60, 36, 4]) {
    room.holdTurnClock(seconds);
    await settle(page, 900);
    const seen = await shares(page);
    const ok = agree(seen) && Math.abs(seen.bar - seconds / 60) < 0.01;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${w}x${h} ${seconds} of 60 s: bar ${(seen.bar * 100).toFixed(1)} %, arc ${(seen.arc * 100).toFixed(1)} %`);
    together &&= ok;
  }
  await page.context().close();
}
const results = await Promise.all(sizes.map(async (size) => {
  const [w, h] = size.split('x').map(Number);
  const { page } = await heroTurnScene(browser, { w, h, room: { timer: 12, frozen: false } });
  const button = page.locator('[data-qa="more-time"]');
  await button.waitFor({ timeout: 9000 });
  await settle(page, 300);
  await shot(page, `time-reserve/${size}`);
  const { problems } = await measure(page, { minTarget: w <= 1024 ? 44 : 24 });
  const box = await button.boundingBox();
  const seats = await page.locator('[data-qa="seat"]').evaluateAll((all) => all.map((s) => s.getBoundingClientRect().toJSON()));
  const touches = seats.some((s) => box.x < s.right && s.left < box.x + box.width && box.y < s.bottom && s.top < box.y + box.height);
  await button.click();
  await page.waitForTimeout(400);
  const seconds = Number(await page.locator('[data-qa="seat"].is-hero .kyoto-seat-secs').innerText());
  const seen = await shares(page);
  const ok = !touches && !problems.length && agree(seen) && seconds > 30 && (await button.count()) === 0;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${size}: ${seconds} s left${agree(seen) ? '' : `, bar ${seen.bar.toFixed(2)} and arc ${seen.arc.toFixed(2)} differ`}${touches ? ', touches a stool' : ''} ${problems.slice(0, 2).map((p) => JSON.stringify(p)).join(' ')}`);
  return ok;
}));
await browser.close();
process.exit(together && results.every(Boolean) ? 0 : 1);
