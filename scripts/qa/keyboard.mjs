/**
 * With the keyboard alone: every place the Tab key stops at is on the screen and looks different from the same place
 * without the focus. A window opened with Enter takes the focus, keeps it, closes with Escape and gives it back. Sitting down and playing never drop it.
 *   node scripts/qa/keyboard.mjs [WxH,...]
 */
import { createRequire } from 'node:module';
import { launch, openPage, heroTurnScene, raiseThenFold, MockRoom, BASE, settle } from './harness.mjs';
import { mockSocial, NOBODY } from './social-mock.mjs';

const sharp = createRequire(import.meta.url)('sharp');
const sizes = (process.argv[2] ?? '1366x768,393x852,844x390').split(',').map((s) => s.split('x').map(Number));
const fails = [];
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) fails.push(msg);
};

/** What has the focus and where it is; null while the focus is on the page itself. */
const stop = () => {
  const el = document.activeElement;
  if (!el || el === document.body) return null;
  const r = (el.querySelector('.kyoto-pslider-thumb') ?? el).getBoundingClientRect();
  const label = (el.getAttribute('aria-label') ?? el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const [left, top] = [Math.max(0, r.left - 8), Math.max(0, r.top - 8)];
  return {
    name: `${el.tagName.toLowerCase()}.${el.classList[0] ?? ''} "${label}"`,
    writes: el.matches('input:not([type="range"]), textarea'), // shows its caret
    clip: { x: left, y: top, width: Math.min(innerWidth, r.right + 8) - left, height: Math.min(innerHeight, r.bottom + 8) - top },
  };
};
const calm = () => document.getAnimations().forEach((a) => a instanceof CSSTransition && a.finish());

/** Pixels that clearly change (by a sixth of the full range) when the focus goes, per pixel of width and height. */
async function strength(page, clip) {
  const picture = async () => {
    await page.evaluate(calm);
    return sharp(await page.screenshot({ clip })).removeAlpha().raw().toBuffer();
  };
  const on = await picture();
  const el = await page.evaluateHandle(() => document.activeElement);
  await el.evaluate((e) => e.blur());
  const off = await picture();
  await el.evaluate((e) => e.focus({ focusVisible: true }));
  let changed = 0;
  for (let i = 0; i < on.length; i += 3) if (Math.max(...[0, 1, 2].map((c) => Math.abs(on[i + c] - off[i + c]))) > 42) changed++;
  return changed / (clip.width + clip.height);
}

async function walk(page, where) {
  const stops = new Set();
  const faint = [];
  const unseen = [];
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab');
    const here = await page.evaluate(stop);
    if (!here) {
      if (stops.size) break;
      continue;
    }
    if (stops.has(here.name)) continue;
    stops.add(here.name);
    if (here.clip.width <= 8 || here.clip.height <= 8) unseen.push(here.name);
    else if (!here.writes) {
      const s = await strength(page, here.clip);
      if (s < 0.5) faint.push(`${here.name} (${s.toFixed(2)})`);
    }
  }
  check(stops.size > 1, `${where}: Tab stops at ${stops.size} places`);
  check(!faint.length, `${where}: every stop shows the focus clearly ${faint.join(', ')}`);
  check(!unseen.length, `${where}: every stop is on the screen ${unseen.join(', ')}`);
}

async function lobby(browser, [w, h], view) {
  const page = await openPage(browser, { w, h });
  await page.route('**/api/account/me', (r) => r.fulfill({ status: 404, json: { error: 'ACCOUNTS_OFF' } }));
  await page.route('**/api/match/**', (r) => r.fulfill({ status: 404, json: { error: 'MATCH_OFF' } }));
  await page.goto(`${BASE}/`);
  await settle(page, 900);
  await page.locator(view).first().click();
  await settle(page, 900);
  await walk(page, `${w}x${h} lobby ${view.slice(10, -2)}`);
  await page.context().close();
}

async function ownTurn(browser, [w, h]) {
  const { page } = await heroTurnScene(browser, { w, h, policy: raiseThenFold(25) });
  await settle(page, 900);
  await walk(page, `${w}x${h} own turn`);
  await page.context().close();
}

/** Alone at a table: the top line invites friends. */
async function waiting(browser, [w, h]) {
  const room = await new MockRoom({ seats: 6 }).init();
  const page = await openPage(browser, { w, h });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await settle(page, 700);
  await room.seatHero(0);
  await settle(page, 900);
  await walk(page, `${w}x${h} waiting`);
  await page.context().close();
}

/** Watching a table with free chairs and bots: every chair can be taken. */
async function watching(browser, [w, h]) {
  const room = await new MockRoom({ seats: 6, bots: true }).init();
  const page = await openPage(browser, { w, h });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  // The empty table that stands there first has a way back to the lobby, and it leaves with it.
  await page.waitForFunction(() => document.querySelector('.kyoto-stage') && !document.querySelector('[data-qa="table-gate"]'));
  await settle(page, 1200);
  await walk(page, `${w}x${h} watching`);
  await page.context().close();
}

/** The window of another player and Floppy's question. */
async function windows(browser, [w, h]) {
  const room = await new MockRoom({ seats: 6 }).init();
  const page = await openPage(browser, { w, h });
  await mockSocial(page, { state: NOBODY });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await settle(page, 700);
  await room.fill(0);
  await room.seatHero(0);
  await settle(page, 900);
  const inside = () => page.evaluate(() => document.querySelector('[role="dialog"]')?.contains(document.activeElement) ?? false);
  for (const opener of ['[aria-label$="ansehen"][aria-label*="Mara"]', '[data-qa="croupier-tap"]']) {
    const where = `${w}x${h} window of ${opener}`;
    await page.locator(opener).first().focus();
    await page.keyboard.press('Enter');
    await settle(page, 700);
    check(await inside(), `${where}: takes the focus`);
    for (let i = 0; i < 6; i++) await page.keyboard.press('Tab');
    check(await inside(), `${where}: keeps the focus`);
    await page.keyboard.press('Escape');
    await settle(page, 700);
    check((await page.locator('[role="dialog"]').count()) === 0, `${where}: Escape closes it`);
    check(await page.evaluate((s) => document.activeElement?.matches(s), opener), `${where}: gives the focus back`);
  }
  await page.context().close();
}

/** The host opens the Host-Steuerung from the menu: the menu closes for it, so the focus goes back to what opened the menu. */
async function hostFromMenu(browser, [w, h]) {
  const where = `${w}x${h} Host-Steuerung from the menu`;
  const room = await new MockRoom({ seats: 6 }).init();
  const page = await openPage(browser, { w, h });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await room.seatHero(0);
  await settle(page, 900);
  const menu = '[data-qa="menu"], [aria-label="Menü öffnen"]';
  await page.locator(menu).first().focus();
  await page.keyboard.press('Enter');
  await settle(page, 600);
  const host = page.locator('[data-qa="mobile-host"]');
  if (await host.count()) {
    await host.focus();
    await page.keyboard.press('Enter');
    await settle(page, 700);
    check(await page.evaluate(() => document.querySelector('[role="dialog"][aria-label="Host-Steuerung"]')?.contains(document.activeElement) ?? false), `${where}: takes the focus`);
    await page.keyboard.press('Escape');
    await settle(page, 600);
    check(await page.evaluate((s) => document.activeElement?.matches(s) ?? false, menu), `${where}: gives the focus back to the menu button`);
  }
  await page.context().close();
}

/** From an empty chair to the end of the own turn: the focus is always on something, and every move is said once. */
async function playing(browser, [w, h]) {
  const where = `${w}x${h} playing`;
  const room = await new MockRoom({ seats: 6 }).init();
  const page = await openPage(browser, { w, h });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await settle(page, 700);
  await room.fill(0);
  await settle(page, 500);
  const chair = '[aria-label="Platz 1 nehmen"]';
  const has = (s) => page.evaluate((sel) => document.activeElement?.matches(sel) ?? false, s);
  const group = (name) => `[data-own-keys][aria-label="${name}"]`;

  await page.locator(chair).focus();
  await page.keyboard.press('Enter');
  await settle(page, 500);
  check(await has('[role="dialog"] input'), `${where}: the question for the name has the focus`);
  await page.keyboard.press('Escape');
  await settle(page, 400);
  check(await has(chair), `${where}: Escape gives the focus back to the chair`);
  await page.keyboard.press('Enter');
  await settle(page, 400);
  await page.keyboard.type('Lena');
  await page.keyboard.press('Enter');
  await settle(page, 700);
  check(await has('main'), `${where}: after sitting down the table has the focus until there is something to press`);

  await room.start();
  await settle(page, 700);
  const policy = raiseThenFold(25);
  while (room.state().activeSeatIndex !== 0) {
    await room.runTo(0, policy, 1);
    await settle(page, 150);
  }
  await settle(page, 1000);
  check(await has(group('Aktionen')), `${where}: the own turn takes the focus to its buttons`);
  const spoken = () => page.locator('[data-qa="spoken"]').textContent();
  check(/: Fold\. Du bist am Zug$/.test(await spoken()), `${where}: the last move and the own turn are said ("${await spoken()}")`);
  const bets = await page.locator('[data-bet-seat] .kyoto-sr-only').allTextContents();
  check(bets.length > 0 && bets.every((b) => /^\S+, Einsatz $/.test(b)), `${where}: every bet has its name (${bets.join('| ')})`);

  await page.locator('[data-action="call"]').focus();
  await page.keyboard.press('Enter');
  await settle(page, 700);
  const next = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName);
  check(next === 'Vorab-Aktionen' || next === 'Aktionen' || next === 'MAIN', `${where}: after Call the focus is on "${next}"`);

  const own = w < 600 ? '[data-qa="sticker-trigger"]' : '.kyoto-seat.is-hero';
  await page.locator(own).focus();
  await page.keyboard.press('Enter');
  await settle(page, 700);
  check(await has('[data-qa="sticker-circle"]:not(:disabled)'), `${where}: the sticker menu has the focus on its first sticker`);
  await page.keyboard.press('Escape');
  await settle(page, 500);
  check(await has(own), `${where}: Escape gives the focus back to what opened the stickers`);
  await page.context().close();
}

const browser = await launch();
const VIEWS = ['[data-qa="casual-create-open"]', '[data-qa="mode-competitive"]', '[data-qa="mode-rangliste"]', '[data-qa="mode-shop"]'];
const scenes = sizes.flatMap((s) => [...VIEWS.map((v) => () => lobby(browser, s, v)), () => ownTurn(browser, s), () => windows(browser, s), () => hostFromMenu(browser, s), () => waiting(browser, s), () => watching(browser, s), () => playing(browser, s)]);
const lane = async () => {
  for (let run = scenes.shift(); run; run = scenes.shift()) await run().catch((e) => check(false, String(e).split('\n')[0]));
};
await Promise.all(Array.from({ length: 4 }, lane));
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall keyboard checks passed');
process.exit(fails.length ? 1 : 0);
