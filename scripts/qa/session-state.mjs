/**
 * What the browser keeps between two server messages must not outlive its moment:
 *   - a pre-action of the last hand never plays in the next one, even when the player opens that hand
 *   - a competitive table is settled once, however often it is opened again
 *   - a lobby in another tab leaves a running competitive table alone, and brings the player back to a left one
 *   - a table that was started anew sends its players back to the lobby with their buy-in
 *   - no answer from a table moves no chips
 *   node scripts/qa/session-state.mjs [WxH,...]
 */
import { launch, openPage, MockRoom, BASE, settle } from './harness.mjs';

const sizes = (process.argv[2] ?? '393x852,1366x768').split(',').map((s) => s.split('x').map(Number));
const fails = [];
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) fails.push(msg);
};

/** Heads-up: the big blind queues Check / Fold, the opponent folds, and the next hand starts with the hero to act. */
async function preActionEndsWithTheHand(browser, [w, h]) {
  const id = `${w}x${h}`;
  const room = await new MockRoom({ seats: 2, timings: { autoStartDelayMs: 100, showWindowMs: 100 } }).init();
  const page = await openPage(browser, { w, h });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await settle(page, 800);
  await room.fill(0, 1);
  await room.seatHero(0);
  await room.start();
  if (room.state().activeSeatIndex === 0) {
    await room.table.handleMessage(room.pageConnId, { type: 'game:action', handId: room.state().handId, actionSeq: room.state().actionSeq, action: 'fold' });
    await page.waitForFunction(() => document.querySelectorAll('.kyoto-pre button, .m-dock--pre button').length > 0, null, { timeout: 8000 });
  }
  await settle(page, 600);
  const first = room.state().handId;
  await page.locator('.kyoto-pre button, .m-dock--pre button').filter({ hasText: 'Fold' }).first().click();
  await settle(page, 200);
  check(room.actions().length === 0, `${id} the pre-action waits for the own turn`);
  await room.npcAct(1, 'fold');
  for (let i = 0; i < 40 && room.state().handId === first; i++) await page.waitForTimeout(100);
  await settle(page, 1200);
  const st = room.state();
  check(st.handId !== first && st.activeSeatIndex === 0, `${id} the next hand has the hero to act`);
  check(room.actions().length === 0, `${id} nothing of the last hand plays in the next one ${JSON.stringify(room.actions().map((a) => a.action))}`);
  await page.context().close();
}

const COMP = 'COMP-BASALT-QA234';
const COMP_URL = `${BASE}/room/${COMP}`;
const competitiveRoom = () =>
  new MockRoom({ roomCode: COMP, seats: 6, sb: 10, bb: 20, frozen: false, timings: { reconnectGraceMs: 2500, competitiveFillMs: 60_000 } }).init();

/** A browser that just paid 1.500 of its 5.000 chips for a seat at the competitive table. */
async function buyIn(page) {
  await page.addInitScript((room) => {
    if (localStorage.getItem('kyoto_competitive_profile_v1')) return;
    const openSession = { roomCode: room, tierId: 'basalt', buyIn: 1500, startedAt: Date.now() };
    localStorage.setItem('kyoto_competitive_profile_v1', JSON.stringify({ playerId: 'qa', displayName: 'Luis', bankroll: 3500, rp: 0, openSession }));
    localStorage.setItem('kyoto_lobby_mode', 'competitive');
    sessionStorage.setItem(`kyoto_comp_join:${room}`, JSON.stringify({ tierId: 'basalt', name: 'Luis', buyIn: 1500, strikesInLast24h: 0, currentRp: 0 }));
  }, COMP);
}
const profileOf = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('kyoto_competitive_profile_v1')));
const seatedAt = (room) => room.state().seats.some((s) => s?.name === 'Luis');
async function until(fn, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}

async function settledOnce(browser) {
  const room = await competitiveRoom();
  const page = await openPage(browser, { w: 1366, h: 768 });
  await buyIn(page);
  await room.attach(page);
  await page.goto(COMP_URL);
  check(await until(() => seatedAt(room)), 'competitive: the buy-in takes a seat');
  await settle(page, 400);
  await room.table.handleMessage(room.pageConnId, { type: 'seat:leave' });
  await page.waitForURL(`${BASE}/`);
  await page.waitForSelector('[data-qa="competitive-summary"]');
  check((await profileOf(page)).bankroll === 5000, 'competitive: leaving pays the stack back');
  // The table repeats its settlement. Whoever comes back to look on stays, and nothing is booked again.
  await page.goto(COMP_URL);
  await page.waitForSelector('[data-qa="competitive-watch"]');
  await settle(page, 800);
  check(page.url() === COMP_URL, 'competitive: whoever opens the table again looks on');
  const p = await profileOf(page);
  check(p.bankroll === 5000 && p.sessionsPlayed === 1, `competitive: opening the table again pays nothing more (${p.bankroll}, ${p.sessionsPlayed} session)`);
  await page.context().close();
}

async function twoTabs(browser) {
  const room = await competitiveRoom();
  const table = await openPage(browser, { w: 1366, h: 768 });
  await buyIn(table);
  await room.attach(table);
  await table.goto(COMP_URL);
  await until(() => seatedAt(room));
  await settle(table, 400);

  const lobby = await table.context().newPage();
  await lobby.clock.install();
  await room.attach(lobby);
  const line = lobby.locator('[data-qa="left-table"]');
  await lobby.goto(`${BASE}/`);
  await line.waitFor();
  await settle(lobby, 800);
  await lobby.clock.fastForward(30_000);
  check((await line.textContent()).includes('anderen Tab'), 'two tabs: the lobby says that another tab plays');
  check(seatedAt(room) && (await profileOf(lobby)).bankroll === 3500, 'two tabs: the running table and the buy-in stay as they are');
  check(await lobby.locator('[data-qa="competitive-start"]').isDisabled(), 'two tabs: no second buy-in meanwhile');

  await table.close();
  await room.table.disconnect('page-1'); // a closed tab ends its socket; the routed one stays silent about it
  const back = lobby.locator('[data-qa="competitive-start"]');
  check(await until(async () => (await back.textContent()) === 'Zurück an den Tisch'), 'left table: the lobby offers the way back');
  await back.click();
  await lobby.waitForURL(COMP_URL);
  check(await until(() => room.state().seats.some((s) => s?.name === 'Luis' && s.isConnected)), 'left table: the same seat goes on');
  check(!room.sent.some((m) => m.type === 'seat:leave'), 'left table: nobody left it without being asked');

  await lobby.goBack();
  await line.waitFor();
  check(await until(() => !seatedAt(room)), 'left table: away too long, the table settles the seat');
  await lobby.clock.fastForward(96_000);
  await lobby.waitForSelector('[data-qa="competitive-summary"]', { timeout: 8000 });
  const p = await profileOf(lobby);
  check(p.openSession === null && p.bankroll === 5000 && p.sessionsPlayed === 1, `left table: the lobby books that settlement (${p.bankroll})`);
  await lobby.context().close();
}

async function startedAnew(browser, [w, h]) {
  const id = `${w}x${h} table started anew:`;
  const before = await competitiveRoom();
  const page = await openPage(browser, { w, h });
  await buyIn(page);
  await before.attach(page);
  await page.goto(COMP_URL);
  check(await until(() => seatedAt(before)), `${id} the buy-in took a seat`);
  await settle(page, 400);
  await (await competitiveRoom()).attach(page);
  for (const ws of before.pageConns.values()) ws.close({ code: 1012 });
  const said = page.locator('[data-qa="join-refusal"]');
  await said.waitFor({ timeout: 8000 });
  check(/neu gestartet.*deinen Chips/.test(await said.innerText()), `${id} the lobby says why (${await said.innerText()})`);
  const p = await profileOf(page);
  check(p.bankroll === 5000 && !p.openSession, `${id} the buy-in is back (${p.bankroll})`);
  await page.context().close();
}

async function noAnswerNoChips(browser) {
  const page = await openPage(browser, { w: 393, h: 852 });
  await buyIn(page);
  await page.addInitScript((room) => localStorage.setItem(`pokerclub:session:${room}`, JSON.stringify({ playerId: 'x', seatToken: 'y' })), COMP);
  await page.clock.install();
  await page.routeWebSocket(/\/parties\/main\//, () => undefined);
  await page.goto(`${BASE}/`);
  await page.waitForSelector('[data-qa="left-table"]');
  await page.clock.fastForward(120_000);
  await settle(page, 500);
  const p = await profileOf(page);
  check(p.bankroll === 3500 && p.openSession?.roomCode === COMP, 'silent table: the buy-in is neither lost nor paid back');
  await page.context().close();
}

const browser = await launch();
const scenes = [
  ...sizes.map((s) => [s.join('x'), () => preActionEndsWithTheHand(browser, s)]),
  ...sizes.map((s) => [`${s.join('x')} started anew`, () => startedAnew(browser, s)]),
  ['settled once', () => settledOnce(browser)],
  ['two tabs', () => twoTabs(browser)],
  ['silent table', () => noAnswerNoChips(browser)],
];
await Promise.all(scenes.map(([name, run]) => run().catch((e) => check(false, `${name}: ${String(e).split('\n')[0]}`))));
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall session checks passed');
process.exit(fails.length ? 1 : 0);
