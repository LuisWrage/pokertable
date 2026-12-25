/**
 * The end of a private round against the real site (`npm run dev`): the waiting table asks people over, three hands are
 * played, both leave, look back, and land together at the next table.
 *   node scripts/qa/evening-local.mjs [WxH of the first player] [WxH of the second]
 */
import { launch, openPage, settle, shot } from './harness.mjs';

const APP = process.env.QA_BASE ?? 'http://localhost:5173';
const sizes = process.argv.slice(2).length ? process.argv.slice(2) : ['393x852', '1440x900'];
let failed = 0;
const check = (ok, what) => {
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
};
const browser = await launch();
const code = `CLUB-${Array.from({ length: 5 }, () => 'ABCDEFGHJKMNPQRSTUVW'[Math.floor(Math.random() * 20)]).join('')}`;

async function sit(name, size) {
  const [w, h] = size.split('x').map(Number);
  const page = await openPage(browser, { w, h, floppy: 'off' });
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript((n) => localStorage.setItem('pokerclub:name', n), name);
  page.wire = [];
  page.on('websocket', (ws) => ws.on('framereceived', (f) => page.wire.push(String(f.payload))));
  await page.goto(`${APP}/room/${code}`);
  await page.locator('[data-qa="empty-seat"]:visible').first().click();
  if (await page.locator('.hud-modal').isVisible().catch(() => false)) await page.locator('.hud-modal button[type="submit"]').click();
  await page.waitForSelector('[data-qa="seat"].is-hero');
  return page;
}
const luis = await sit('Luis', sizes[0]);
await luis.waitForSelector('[data-qa="waiting-share"]');
await settle(luis, 600);
await shot(luis, `evening-local/waiting-${sizes[0]}`);
await luis.locator('[data-qa="waiting-qr"]').click();
await luis.waitForSelector('[data-qa="qr-code"]');
await shot(luis, `evening-local/qr-${sizes[0]}`);
await luis.keyboard.press('Escape');

const mara = await sit('Mara', sizes[1]);
const both = [luis, mara];
await luis.getByRole('button', { name: 'Hand starten' }).click();
const fold = '[data-action="fold"]:enabled:visible, .kyoto-btn-fold:enabled:visible';
const evening = () => JSON.parse(luis.wire.findLast((f) => f.includes('"state:sync"')) ?? '{}').state?.evening;
for (let hand = 1; hand <= 3; hand++) {
  while ((evening()?.hands ?? 0) < hand) {
    for (const page of both) if (await page.locator(fold).count()) await page.locator(fold).first().click({ timeout: 1000 }).catch(() => {});
    await luis.waitForTimeout(250);
  }
}
check(evening()?.hands === 3, `the table counts the hands: ${JSON.stringify(evening())}`);
const leave = async (page) => {
  await page.locator('[aria-label="Abrechnung öffnen"], [aria-label="Menü öffnen"], [aria-label="Menü"]').first().click();
  await page.locator('[data-qa="exit-lobby"]').click();
  // In the middle of a hand the menu asks once more.
  await page.waitForSelector('[data-qa="exit-confirm"], [data-qa="evening"]');
  if (await page.locator('[data-qa="exit-confirm"]').isVisible()) await page.locator('[data-qa="exit-confirm"]').click();
  await page.waitForSelector('[data-qa="evening"]', { timeout: 8000 });
  await settle(page, 700);
};
await leave(luis);
check(/Hände$/.test(await luis.locator('.evening-head p').innerText()), `leaving shows the evening: ${await luis.locator('.evening-head').innerText()}`);
check((await luis.locator('.evening-rows li').count()) === 2 && (await luis.locator('.is-me .evening-name').innerText()) === 'Luis', 'with everybody and the own row');
await shot(luis, `evening-local/recap-${sizes[0]}`);
await mara.locator('[data-qa="waiting-look-back"]').click();
await mara.waitForSelector('[data-qa="evening"]');
await settle(mara, 700);
await shot(mara, `evening-local/recap-${sizes[1]}`);
check(true, 'whoever stays alone can look back too');
const [saved] = await Promise.all([mara.waitForEvent('download', { timeout: 10000 }), mara.locator('[data-qa="evening-share"]').click()]);
await saved.saveAs('.claude/qa-screenshots/evening-local/picture.png');
check(saved.suggestedFilename() === 'pokerabend.png', 'the evening becomes a picture');

await luis.locator('[data-qa="evening-next"]').click();
await luis.waitForURL((url) => url.pathname.startsWith('/room/CLUB-') && !url.pathname.includes(code));
await mara.waitForFunction(() => document.querySelector('[data-qa="evening-next"]')?.textContent === 'Zur nächsten Runde');
check((await mara.locator('.evening-asked').innerText()) === 'Luis hat die nächste Runde eröffnet.', 'the other one is asked over');
await mara.locator('[data-qa="evening-next"]').click();
for (const page of both) await page.waitForSelector('[data-qa="seat"].is-hero', { timeout: 15000 });
await luis.getByRole('button', { name: 'Hand starten' }).waitFor({ timeout: 10000 });
check(new URL(luis.url()).pathname === new URL(mara.url()).pathname, 'both sit at the next table');
const errors = both.flatMap((page) => page.errors).filter((e) => !/40[14]|410/.test(e));
check(!errors.length, `no page errors ${errors[0] ?? ''}`);
await browser.close();
console.log(failed ? `\n${failed} FAILED` : '\nall good');
process.exit(failed ? 1 : 0);
