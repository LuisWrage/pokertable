/**
 * A tournament against the real site (`npm run dev`): made in the form, played all in by two people until one has everything;
 * then one with a full table, to see how it looks for somebody who is out.
 *   node scripts/qa/tournament-local.mjs [WxH of the first player] [WxH of the second]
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

async function visit(name, size) {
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
  page.on('websocket', (ws) => ws.on('framereceived', (f) => page.wire.push(String(f.payload))));
  page.size = size;
  return page;
}
const state = (page) => JSON.parse(page.wire.findLast((f) => f.includes('"state:sync"')) ?? '{}').state;
const say = (page, message) => page.evaluate((m) => window.sockets.findLast((s) => s.readyState === 1 && s.url.includes('/parties/main/')).send(m), JSON.stringify(message));
const sit = async (page) => {
  await page.locator('[data-qa="empty-seat"]:visible').first().click();
  if (await page.locator('.hud-modal').isVisible().catch(() => false)) await page.locator('.hud-modal button[type="submit"]').click();
  await page.waitForSelector('[data-qa="seat"].is-hero');
};
const picture = async (page, name) => {
  await settle(page, 700);
  await shot(page, `tournament/${name}-${page.size}`);
};
const create = async (page) => {
  await page.goto(APP);
  await page.getByText('Casual', { exact: true }).first().click();
  await page.getByText('Tisch erstellen').first().click();
  await page.locator('[data-qa="game-tournament"]').click();
  await picture(page, 'form');
  await page.locator('[data-qa="casual-create"]').click();
  await page.locator('[data-qa="casual-enter"]').click();
  await sit(page);
  return page.url();
};
/** Everybody puts everything in, hand after hand, until `done`. */
const gamble = async (pages, done) => {
  for (const end = Date.now() + 40_000; !done() && Date.now() < end; await pages[0].waitForTimeout(250)) {
    for (const page of pages) {
      const s = state(page);
      const me = s?.seats.find((seat) => seat?.name === page.who);
      if (me && s.activeSeatIndex === me.seatIndex && me.stack > 0) await say(page, { type: 'game:action', handId: s.handId, actionSeq: s.actionSeq, action: 'allin' }).catch(() => {});
    }
  }
};

const luis = await visit('Luis', sizes[0]);
const mara = await visit('Mara', sizes[1]);
luis.who = 'Luis';
mara.who = 'Mara';
const link = await create(luis);
await mara.goto(link);
await sit(mara);
await luis.getByRole('button', { name: 'Turnier starten' }).waitFor();
await picture(luis, 'before');
await luis.getByRole('button', { name: 'Turnier starten' }).click();
await luis.waitForSelector('[data-qa="tournament-status"]:visible');
check(/^Blinds steigen in \d:\d\d auf 15 \/ 30$/.test(await luis.locator('[data-qa="tournament-status"]:visible').getAttribute('aria-label')), 'the next blinds and their time are on the table');
await picture(luis, 'hand');
await picture(mara, 'hand');
await gamble([luis, mara], () => state(luis)?.tournament?.over);
const places = state(luis).tournament?.places ?? [];
check(places.length === 2 && places[0].place === 1, `it has a winner: ${JSON.stringify(places.map((p) => [p.place, p.name]))}`);
for (const page of [luis, mara]) await page.waitForSelector('[data-qa="tournament-over"]', { timeout: 20000 });
await picture(luis, 'over');
await picture(mara, 'over');
await luis.locator('[data-qa="waiting-look-back"]').click();
await luis.waitForSelector('[data-qa="evening"]');
check((await luis.locator('.evening-head').innerText()).includes(`${places[0]?.name} gewinnt das Turnier`), 'the result names the winner');
await picture(luis, 'result');
const [saved] = await Promise.all([luis.waitForEvent('download', { timeout: 10000 }), luis.locator('[data-qa="evening-share"]').click()]);
await saved.saveAs('.claude/qa-screenshots/tournament/picture.png');
await luis.locator('[data-qa="evening-next"]').click();
await luis.waitForURL((url) => url.href !== link && url.pathname.startsWith('/room/'));
await luis.waitForSelector('[data-qa="seat"].is-hero');
check(!!state(luis).config.tournament, 'the next round is a tournament again');

await mara.goto(luis.url());
await mara.waitForSelector('[data-qa="seat"]');
if (!(await mara.locator('[data-qa="seat"].is-hero').count())) await sit(mara);
await say(luis, { type: 'host:setFillBots', enabled: true });
await luis.waitForFunction(() => document.querySelectorAll('[data-qa="seat"]').length === 6, null, { timeout: 60000 });
await luis.getByRole('button', { name: 'Turnier starten' }).click();
await luis.waitForSelector('[data-qa="tournament-status"]:visible');
const jonas = await visit('Jonas', sizes[0]);
await jonas.goto(luis.url());
await jonas.waitForSelector('[data-qa="tournament-out"]:visible');
check(!(await jonas.locator('[data-qa="empty-seat"]:visible').count()) && !(await jonas.locator('[data-qa="quick-seat"]:visible').count()), 'whoever comes later only watches');
await picture(jonas, 'watching');
const lost = () => state(luis)?.tournament?.places.find((p) => p.place > 1 && ['Luis', 'Mara'].includes(p.name));
await gamble([luis, mara], lost);
const loser = lost()?.name === 'Luis' ? luis : mara;
await loser.waitForSelector('[data-qa="tournament-out"]:visible', { timeout: 20000 });
check((await loser.locator('[data-qa="tournament-out"]:visible').innerText()).includes(`Platz ${lost()?.place} von 6`), 'whoever is out reads the own place');
await picture(loser, 'out');
await luis.locator('[aria-label="Abrechnung öffnen"], [aria-label="Menü öffnen"], [aria-label="Menü"]').first().click();
await luis.waitForSelector('[data-qa="tournament-standing"]');
check((await luis.locator('[data-qa="tournament-standing"] tbody tr').count()) === 6, 'the menu shows everybody');
await picture(luis, 'menu');
const errors = [luis, mara, jonas].flatMap((page) => page.errors).filter((e) => !/40[14]|410/.test(e));
check(!errors.length, `no page errors ${errors[0] ?? ''}`);
await browser.close();
console.log(failed ? `\n${failed} FAILED` : '\nall good');
process.exit(failed ? 1 : 0);
