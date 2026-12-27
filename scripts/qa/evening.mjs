/**
 * The look back at a private round, with a full table, a hand with cards and a bluff: everything can be reached, nothing is
 * cut, and the picture for the chat is drawn. Before it, the waiting table with its ways to ask people over.
 *   node scripts/qa/evening.mjs [WxH,...]
 */
import { launch, openPage, MockRoom, BASE, settle, shot } from './harness.mjs';

const sizes = (process.argv[2] ?? '393x852,360x640,844x390,1440x900').split(',').map((s) => s.split('x').map(Number));
let failed = 0;
const check = (ok, what) => {
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
};
/** Buttons a finger would miss, and texts that run out of their box or sideways off the screen. */
const cramped = (scope) => [...document.querySelectorAll(`${scope} button, ${scope} p, ${scope} h2, ${scope} .ui-row-name`)].flatMap((el) => {
  const r = el.getBoundingClientRect();
  if (!r.width) return [];
  const out = [];
  if (el.matches('button') && r.height < 43.5 && matchMedia('(pointer: coarse)').matches) out.push(`${el.textContent} is ${Math.round(r.height)} high`);
  if (r.left < 0 || r.right > innerWidth + 0.5 || el.scrollWidth > el.clientWidth + 1) out.push(`${el.textContent} is cut`);
  return out;
});
const HOUR = 3_600_000;

const browser = await launch();
for (const [w, h] of sizes) {
  const at = `${w}x${h}`;
  const room = await new MockRoom({ seats: 6 }).init();
  const page = await openPage(browser, { w, h, dpr: w > 1000 ? 1 : 2 });
  await page.route(/\/api\/(account|challenges|social|friends)/, (r) => r.fulfill({ status: 404, json: { error: 'ACCOUNTS_OFF' } }));
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForSelector('[data-qa="portrait-table"], .kyoto-stage');
  await room.seatHero(0, 'Luis');
  await page.waitForSelector('[data-qa="waiting-share"]');
  await settle(page, 600);
  await shot(page, `evening/waiting-${at}`);
  const waiting = await page.evaluate(cramped, '[data-qa="waiting-invite"]');
  check(!waiting.length, `${at}: the waiting table ${waiting[0] ?? 'has room for its buttons'}`);
  const near = await page.evaluate(() => {
    const [a] = [document.querySelector('[data-qa="waiting-invite"] .ui-actions').getBoundingClientRect()];
    return [...document.querySelectorAll('[data-qa="empty-seat"], [data-qa="seat"]')].filter((el) => {
      const r = el.getBoundingClientRect();
      return Math.min(r.right, a.right) - Math.max(r.left, a.left) > 1 && Math.min(r.bottom, a.bottom) - Math.max(r.top, a.top) > 1;
    }).length;
  });
  check(near === 0, `${at}: no button on a stool`);

  await room.fill(0);
  await room.start();
  const state = room.table.debugServerState();
  const nets = [1240, 310, 0, -420, -1130, 0];
  [...room.table.table?.players?.values() ?? []].forEach((meta, i) => { meta.totalBuyIn -= nets[i] ?? 0; });
  state.evening = {
    hands: 84, startedAt: Date.now() - 2.2 * HOUR, endedAt: Date.now(),
    best: { name: 'Friederike', chips: 1200, hand: 'Flush', cards: ['AD', 'KD', '9D', '6D', '2D'] },
    bluff: { name: 'Benedikt', chips: 340, cards: ['7C', '2D'] },
  };
  const menu = page.locator('[aria-label="Menü öffnen"]').first();
  room.table.broadcast?.();
  await room.table.handleMessage(room.pageConnId, { type: 'seat:sitOut', sittingOut: false });
  await menu.click();
  await page.locator('[data-qa="exit-lobby"]').click();
  await page.waitForSelector('[data-qa="exit-confirm"], [data-qa="evening"]');
  if (await page.locator('[data-qa="exit-confirm"]').count()) await page.locator('[data-qa="exit-confirm"]').click();
  await page.waitForSelector('[data-qa="evening"]', { timeout: 8000 });
  await settle(page, 700);
  await shot(page, `evening/recap-${at}`);
  const heard = await page.evaluate(() => [...document.querySelectorAll('main, h1, button')].filter((el) => !el.closest('[inert]') && !el.closest('[data-qa="evening"]')).length);
  check(heard === 0, `${at}: nothing of the table behind it can be reached or is read out (${heard})`);
  const recap = await page.evaluate(cramped, '[data-qa="evening"]');
  check(!recap.length, `${at}: the look back ${recap.join(', ') || 'is whole'}`);
  await page.locator('[data-qa="evening-lobby"]').scrollIntoViewIfNeeded();
  check(await page.locator('[data-qa="evening-next"]').count() === 0, `${at}: others still play, so nobody is asked away`);
  const [saved] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.locator('[data-qa="evening-share"]').click()]);
  await saved.saveAs(`.claude/qa-screenshots/evening/picture-${at}.png`);
  await page.locator('[data-qa="evening-lobby"]').click();
  await page.waitForURL((url) => url.pathname === '/');
  const errors = page.errors.filter((e) => !/404|410/.test(e));
  check(!errors.length, `${at}: no page errors ${errors[0] ?? ''}`);
  await page.close();
}
await browser.close();
console.log(failed ? `\n${failed} FAILED` : '\nall good');
process.exit(failed ? 1 : 0);
