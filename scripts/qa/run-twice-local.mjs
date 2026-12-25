/**
 * An all-in whose board comes twice, against the real site (`npm run dev`): both agree, the first half has a winner, the
 * cards go and come again, the menu shows both boards.
 *   node scripts/qa/run-twice-local.mjs [WxH of the first player] [WxH of the second]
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
await fetch(`${APP}/parties/main/${code}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: APP }, body: JSON.stringify({ sb: 5, bb: 10, stack: 1000, timer: 25, seats: 6, runTwice: true }) });

async function sit(name, size) {
  const [w, h] = size.split('x').map(Number);
  const page = await openPage(browser, { w, h, floppy: 'off' });
  await page.addInitScript((n) => {
    localStorage.setItem('pokerclub:name', n);
    window.sockets = [];
    window.WebSocket = class extends window.WebSocket {
      constructor(...args) {
        super(...args);
        window.sockets.push(this);
      }
    };
  }, name);
  page.wire = [];
  page.size = size;
  page.on('websocket', (ws) => ws.on('framereceived', (f) => page.wire.push(String(f.payload))));
  await page.goto(`${APP}/room/${code}`);
  await page.locator('[data-qa="empty-seat"]:visible').first().click();
  if (await page.locator('.hud-modal').isVisible().catch(() => false)) await page.locator('.hud-modal button[type="submit"]').click();
  await page.waitForSelector('[data-qa="seat"].is-hero');
  return page;
}
const states = (page) => page.wire.filter((f) => f.includes('"state:sync"')).map((f) => JSON.parse(f).state);
const state = (page) => states(page).at(-1);
const until = async (what, limit = 20_000) => {
  for (const end = Date.now() + limit; !what() && Date.now() < end; ) await luis.waitForTimeout(60);
  return what();
};
const picture = (page, name) => shot(page, `run-twice/${name}-${page.size}`);

const luis = await sit('Luis', sizes[0]);
const mara = await sit('Mara', sizes[1]);
await luis.getByRole('button', { name: 'Hand starten' }).click();
await until(() => state(luis)?.activeSeatIndex !== null && state(luis)?.street === 'preflop');
const onTurn = () => (state(luis).seats[state(luis).activeSeatIndex].name === 'Luis' ? luis : mara);
for (let i = 0; i < 2; i++) {
  const { handId, actionSeq } = state(luis);
  await onTurn().evaluate((m) => window.sockets.findLast((s) => s.readyState === 1 && s.url.includes('/parties/main/')).send(m), JSON.stringify({ type: 'game:action', handId, actionSeq, action: 'allin' }));
  await until(() => state(luis).actionSeq > actionSeq || state(luis).twiceOffer);
}
for (const page of [luis, mara]) await page.waitForSelector('[data-qa="twice-choice"]', { timeout: 8000 });
await settle(luis, 900);
await Promise.all([picture(luis, 'ask'), picture(mara, 'ask')]);
await luis.locator('[data-qa="twice-yes"]').click();
await luis.waitForSelector('[data-qa="twice-choice"]', { state: 'detached' });
check(state(luis).twiceOffer?.waiting.length === 1, 'the table waits for the other one');
await mara.locator('[data-qa="twice-yes"]').click();
await until(() => state(luis).twice?.winners);
await luis.waitForTimeout(1200);
await Promise.all([picture(luis, 'half'), picture(mara, 'half')]);
const [half] = states(luis).filter((s) => s.twice?.winners);
check(half.board.length === 5 && !half.lastHandLog, `the first half has a winner: ${JSON.stringify(half.twice.winners.map((w) => [w.name, w.hand]))}`);
await until(() => state(luis).twice?.run === 2 && state(luis).board.length === 3);
await luis.waitForTimeout(900);
await Promise.all([picture(luis, 'again'), picture(mara, 'again')]);
check((await mara.locator('[data-qa="turn-banner"]').innerText()).trim() === 'Zweites Mal', 'the second time is called that');
await until(() => state(luis).lastHandLog);
await luis.waitForSelector('[data-qa="winner-line"]:has-text("rst gewinn"), [data-qa="winner-line"]:has-text("beide Male")');
const log = state(luis).lastHandLog;
check(log.twice?.board.length === 5 && log.board.length === 5, `both boards are kept, ${await luis.locator('[data-qa="winner-line"]').innerText()}`);
check(log.winners.reduce((n, w) => n + w.amount, 0) === 2000, 'the whole pot is paid');
await settle(luis, 900);
await Promise.all([picture(luis, 'end'), picture(mara, 'end')]);
await mara.locator('[aria-label="Abrechnung öffnen"], [aria-label="Menü öffnen"], [aria-label="Menü"]').first().click();
await mara.waitForSelector('[data-qa="ledger-last-hand"]');
check((await mara.locator('.kyoto-ledger-board').count()) === 2, 'the menu shows both');
await mara.locator('.kyoto-ledger-board').last().scrollIntoViewIfNeeded();
await settle(mara, 500);
await picture(mara, 'menu');
const errors = [luis, mara].flatMap((page) => page.errors).filter((e) => !/40[14]|410/.test(e));
check(!errors.length, `no page errors ${errors[0] ?? ''}`);
await browser.close();
console.log(failed ? `\n${failed} FAILED` : '\nall good');
process.exit(failed ? 1 : 0);
