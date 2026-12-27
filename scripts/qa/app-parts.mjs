/**
 * The table and the shop are files of their own (src/utils/appParts.ts). Checked on the built app:
 *   - the start page stands without them, then fetches them in the background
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
  check(!files.some((f) => !f.loaded && /RoomShell|CosmeticShop/.test(f.name)), 'the start page does not wait for the table or the shop');
  check(files.some((f) => f.loaded && /RoomShell/.test(f.name)), 'the table is fetched in the background afterwards');
  await page.close();
}
{
  const page = await openPage(browser, { w: 393, h: 852 });
  let opened = 0;
  page.on('load', () => (opened += 1));
  await page.route(isRoomFile, gone, { times: 1 });
  await page.goto(`${BASE}/room/CLUB-QA234`);
  // The room itself, upright `.m-room`, otherwise `.hud-room`: the gate before it (TableGate) carries neither.
  const room = page.locator('.m-room, .hud-room');
  await room.first().waitFor({ timeout: 10_000 }).catch(() => undefined);
  await settle(page, 800);
  check(opened === 2, `a replaced table file reloads the page once (${opened - 1})`);
  check((await room.count()) > 0, 'after that the table opens');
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
  check(await page.locator('[data-qa="error-gate"]').isVisible(), 'and shows the error page with "Neu laden" and "Zur Lobby"');
  await page.close();
}
await browser.close();
console.log(fails.length ? `${fails.length} FAILED` : 'app-parts: all checks passed');
process.exit(fails.length ? 1 : 0);
