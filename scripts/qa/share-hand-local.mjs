/**
 * Sharing against the real site (`npm run dev`): two guests play a hand, one shares it from the menu. Its page plays, the
 * chat gets a sentence and a picture, strangers are not named, a sticker counts, and only the sharer can delete it.
 *   node scripts/qa/share-hand-local.mjs
 */
import { launch, openPage, settle, shot } from './harness.mjs';

const APP = process.env.QA_BASE ?? 'http://localhost:5173';
/** The Worker itself: Vite answers page addresses on its own. */
const WORKER = process.env.QA_WORKER ?? 'http://localhost:8787';
let failed = 0;
const check = (ok, what) => {
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
};
const browser = await launch();
const code = `CLUB-${Array.from({ length: 5 }, () => 'ABCDEFGHJKMNPQRSTUVW'[Math.floor(Math.random() * 20)]).join('')}`;

async function sit(name, seat) {
  const page = await openPage(browser, { w: 1280, h: 720, floppy: 'off' });
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript((n) => localStorage.setItem('pokerclub:name', n), name);
  page.wire = [];
  page.on('websocket', (ws) => {
    ws.on('framereceived', (f) => page.wire.push(String(f.payload)));
  });
  await page.goto(`${APP}/room/${code}`);
  await page.locator('[data-qa="empty-seat"]').nth(seat).click();
  if (await page.locator('.hud-modal').isVisible().catch(() => false)) await page.locator('.hud-modal button[type="submit"]').click();
  await page.waitForSelector('[data-qa="seat"].is-hero');
  return page;
}
const luis = await sit('Luis', 0);
const mara = await sit('Mara', 0);
await luis.getByRole('button', { name: 'Hand starten' }).click();
// Two players: the first one to act folds, whoever that is.
const first = await Promise.race([luis, mara].map((page) => page.locator('.kyoto-btn-fold').waitFor({ timeout: 15000 }).then(() => page)));
await first.locator('.kyoto-btn-fold').click();
await luis.locator('[aria-label="Abrechnung öffnen"]').click();
await luis.locator('[data-qa="played-hands"] button').first().click();
await luis.locator('[data-qa="share-link"]').click();
await luis.waitForSelector('[data-qa="share-watch"]', { timeout: 15000 });
const link = new URL(await luis.evaluate(() => navigator.clipboard.readText()));
const id = link.pathname.split('/').at(-1);
check(/^\/hand\/\w{20}$/.test(link.pathname), 'the link is copied');
check(!mara.wire.some((frame) => frame.includes('hand:shared')), 'nobody else hears about it');

const html = await (await fetch(`${WORKER}/hand/${id}`)).text();
check(/og:title" content="[^"]*gewinnt/.test(html), `the chat reads: ${/og:title" content="([^"]*)/.exec(html)?.[1]}`);
const picture = /og:image" content="([^"]*)/.exec(html)?.[1];
const png = await fetch(picture ?? WORKER);
check(png.headers.get('Content-Type') === 'image/png' && (await png.arrayBuffer()).byteLength > 50_000, 'and shows a picture');
const body = await (await fetch(`${WORKER}/api/hands/${id}`)).text();
check(!body.includes('Mara') && body.includes('Spieler 2') && body.includes('Luis'), 'the stranger is "Spieler 2"');

await luis.goto(link.href);
await luis.waitForSelector('[data-qa="replay-end"].is-active', { timeout: 20000 });
await settle(luis, 1500);
await shot(luis, 'share-hand-local/end');
await luis.locator('[data-qa="replay-stickers"]').click();
await luis.locator('[data-qa="replay-sticker-laugh"]').click();
await luis.waitForSelector('[data-qa="replay-stickers"] img');
await mara.goto(link.href);
await mara.waitForSelector('[data-qa="replay-stickers"] img');
check((await mara.locator('[data-qa="replay-delete"]').count()) === 0, 'a visitor sees the sticker and cannot delete the hand');
await luis.locator('[data-qa="replay-delete"]').click();
await luis.locator('[data-qa="replay-delete-confirm"]').click();
await luis.waitForSelector('text=Diese Hand gibt es nicht mehr.');
check((await fetch(`${WORKER}/api/hands/${id}`)).status === 410, 'deleted for everybody');
const errors = [...luis.errors, ...mara.errors].filter((e) => !/40[14]|410/.test(e));
check(!errors.length, `no page errors ${errors[0] ?? ''}`);
await browser.close();
console.log(failed ? `\n${failed} FAILED` : '\nall good');
process.exit(failed ? 1 : 0);
