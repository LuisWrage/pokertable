/**
 * The table, the reading views of the lobby and the shop are files of their own (src/utils/appParts.ts). Checked on
 * the built app:
 *   - the start page stands without them, within its size, then fetches them in the background
 *   - a view whose file is still on its way shows its name, never an empty room
 *   - a table file that a deploy replaced brings one reload and then the table
 *   - a table file that stays missing brings the error page with a way on, never a reload loop
 *   QA_BASE=http://localhost:4173 node scripts/qa/app-parts.mjs
 */
import { launch, openPage, BASE, settle } from './harness.mjs';

const fails = [];
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) fails.push(msg);
};
/** What the server answers for a file that is gone: the start page (single page app). */
const gone = (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Poker Club</title>' });
/** The scripts of the start page, unpacked: what it was before the modernisation. */
const START_BYTES = 462_000;
const VIEWS = ['RoomShell', 'CosmeticShopView', 'SeasonLeaderboard', 'ChallengesView', 'FriendsView', 'AccountSheet', 'PlayerWindow'];
const isRoomFile = (url) => /\/assets\/RoomShell-[^/]+\.js$/.test(url.pathname);

const browser = await launch();
{
  const page = await openPage(browser, { w: 1366, h: 768 });
  const files = [];
  let loaded = false;
  page.on('load', () => (loaded = true));
  page.on('request', (r) => /\.js$/.test(r.url()) && files.push({ name: r.url().split('/').at(-1), loaded }));
  await page.goto(BASE);
  await page.locator('.lc-lobby').waitFor();
  await settle(page, 1200);
  const first = files.filter((f) => !f.loaded);
  check(!first.some((f) => VIEWS.some((v) => f.name.startsWith(v))), 'the start page does not wait for the table, a view or the shop');
  const sizes = await Promise.all(first.map(async (f) => (await (await fetch(`${BASE}/assets/${f.name}`)).arrayBuffer()).byteLength));
  const bytes = sizes.reduce((sum, n) => sum + n, 0);
  check(bytes > 0 && bytes <= START_BYTES, `the start page loads ${Math.round(bytes / 1000)} KB of scripts, at most ${START_BYTES / 1000}`);
  const missing = VIEWS.filter((v) => !files.some((f) => f.loaded && f.name.startsWith(v)));
  check(missing.length === 0, `all of them are fetched in the background afterwards${missing.length ? `, not ${missing}` : ''}`);
  await page.close();
}
{
  const page = await openPage(browser, { w: 393, h: 852 });
  let release;
  const held = new Promise((done) => (release = done));
  await page.route(/\/assets\/SeasonLeaderboard-[^/]+\.js$/, async (route) => (await held, route.continue()));
  await page.goto(BASE);
  await page.locator('[data-qa="mode-rangliste"]').click();
  check(await page.locator('.lc-sheet[aria-busy] .lc-sheet-title', { hasText: 'Rangliste' }).waitFor({ timeout: 3000 }).then(() => true, () => false), 'a view on its way shows its name');
  release();
  check(await page.locator('[data-qa="season-leaderboard"]').waitFor({ timeout: 5000 }).then(() => true, () => false), 'and then opens');
  await page.close();
}
{
  const page = await openPage(browser, { w: 393, h: 852 });
  let opened = 0;
  page.on('load', () => (opened += 1));
  await page.route(isRoomFile, gone, { times: 1 });
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.locator('[data-qa="table-gate"]').first().waitFor({ timeout: 10_000 }).catch(() => undefined);
  await settle(page, 800);
  check(opened === 2, `a replaced table file reloads the page once (${opened - 1})`);
  check((await page.locator('[data-room-table]').count()) > 0, 'after that the table opens');
  await page.close();
}
{
  const page = await openPage(browser, { w: 393, h: 852 });
  let opened = 0;
  page.on('load', () => (opened += 1));
  await page.route(isRoomFile, gone);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.locator('[data-qa="error-gate"]').waitFor({ timeout: 10_000 }).catch(() => undefined);
  await settle(page, 2500);
  check(opened === 2, `a missing table file does not loop (${opened - 1} reload)`);
  check(await page.locator('[data-qa="error-gate"]').isVisible(), 'and shows the error page with a way on and "Zur Lobby"');
  await page.close();
}
await browser.close();
console.log(fails.length ? `${fails.length} FAILED` : 'app-parts: all checks passed');
process.exit(fails.length ? 1 : 0);
