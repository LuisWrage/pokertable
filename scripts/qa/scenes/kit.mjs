/**
 * What the scenes of the gallery (../gallery.mjs) are built from. A scene is a function: it gets `ctx`, opens its page with
 * `ctx.open()`, brings it into the state its name says and returns it. Every clock a scene shows stands still, so two runs
 * show the same.
 */
import { MockRoom, BASE, SHARED_ID, raiseThenFold, defaultPolicy, settle } from '../harness.mjs';
import { mockSocial } from '../social-mock.mjs';

const HOUR = 3_600_000;
/** What the clock says in the lobby, on the page of an evening and beside a shared hand: day, week and season follow from it. */
export const NOW = Date.UTC(2026, 11, 27, 1, 30);
export const inHours = (n) => NOW + n * HOUR;
export const ROOM = 'CLUB-QA234';

/** `options`: more for the tap or click, such as AT_EDGE. */
export const press = async (page, selector, options) => {
  const el = page.locator(selector).first();
  await el.scrollIntoViewIfNeeded().catch(() => {});
  if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) await el.tap({ timeout: 6000, ...options });
  else await el.click({ timeout: 6000, ...options });
};
/** Near the corner of a button: something may lie over its middle, and Playwright would scroll the page to get at it. */
export const AT_EDGE = { position: { x: 12, y: 12 } };
export const isPortrait = (page) => page.locator('[data-layout="portrait"]').count().then((n) => n > 0);

/**
 * Everything that moves stops where it is: for scenes that show a moment, because a large picture takes a while.
 * `selector`: not at once, but in the frame in which this has come up in full.
 */
export const holdMoment = (page, selector) => page.evaluate((wanted) => new Promise((done) => {
  const look = () => {
    const el = wanted && document.querySelector(wanted);
    if (wanted && !(el && Number(getComputedStyle(el).opacity) >= 0.98)) return requestAnimationFrame(look);
    for (const a of document.getAnimations()) a.pause();
    return done();
  };
  look();
}), selector);

/** Everything that scrolls, at its end. */
export const scrollToEnd = async (page) => {
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('*')) if (el.scrollHeight > el.clientHeight + 20 && /auto|scroll/.test(getComputedStyle(el).overflowY)) el.scrollTop = el.scrollHeight;
  });
  await settle(page, 300);
};

const NOT_THERE = { status: 404, json: { error: 'OFF' } };
/** An answer that never comes. */
export const never = () => {};

/** Nobody is signed in, and nothing waits on the server. */
export async function noServer(page) {
  await page.route(/\/api\/(account|challenges|social|match|evenings)/, (r) => r.fulfill(NOT_THERE));
}

/**
 * Lobby page. `seed` runs in the page before the app starts; `profile`: what differs from a player some weeks into the
 * season; `name: null`: nobody has typed one yet; `routes`: other answers of the server, by address.
 */
export async function lobby(ctx, { seed, account, challenges, social, profile, name = 'Layouttest', routes = {} } = {}) {
  const page = await ctx.open();
  await page.clock.setFixedTime(NOW);
  await page.route('**/api/account/me', (r) => r.fulfill(account ? { json: account } : NOT_THERE));
  await page.route('**/api/hands/week', (r) => r.fulfill({ json: { hand: { id: SHARED_ID, sentence: 'Mina trifft den Flush am River', by: 'Mina', sharedMs: 0, stickers: 4 } } }));
  await page.route('**/api/challenges', (r) => r.fulfill(challenges ? { json: challenges } : NOT_THERE));
  await page.route('**/api/match/**', (r) => r.fulfill(NOT_THERE));
  if (social || account?.account) await mockSocial(page, { account: account ?? undefined, ...social });
  for (const [address, answer] of Object.entries(routes)) await page.route(address, answer);
  await page.addInitScript(([kept, called]) => {
    localStorage.setItem('kyoto_competitive_profile_v1', JSON.stringify(kept));
    if (called) localStorage.setItem('pokerclub:name', called);
  }, [{ playerId: 'qa', displayName: name ?? '', rp: 340, sessionsPlayed: 21, handsPlayed: 612, netBbTotal: 88.5, ...profile }, name]);
  if (seed) await page.addInitScript(seed);
  await page.goto(BASE);
  await settle(page, 1300);
  return page;
}

/** The lobby with one of its views in front, or whatever else a button opens. */
export async function lobbyAt(ctx, button, options, wait = 900) {
  const page = await lobby(ctx, options);
  await press(page, button);
  await settle(page, wait);
  return page;
}

/** The page of a table is open and the table drawn, with nobody at it yet. */
export async function openTable(ctx, roomOptions = {}, { social, seed, floppy } = {}) {
  const room = await new MockRoom({ seats: 6, ...roomOptions }).init();
  const page = await ctx.open(floppy ? { floppy } : {});
  if (seed) await page.addInitScript(seed);
  await room.attach(page);
  if (social) await mockSocial(page, social);
  await page.goto(`${BASE}/room/${ROOM}`);
  await page.waitForSelector('[data-qa="seat"], [data-qa="portrait-table"], .kyoto-stage', { timeout: 15000 });
  return { room, page };
}

/**
 * Table page with `seats - 1` scripted opponents. `hero: false` only watches, `start: false` deals nothing, `policy: null`
 * leaves the first opponent on the clock; otherwise it is the own turn, facing a raise.
 */
export async function table(ctx, { seats = 6, room: o = {}, hero = true, fill = seats - 1, start = true, policy, before, social } = {}) {
  const { room, page } = await openTable(ctx, { seats, ...o }, { social });
  await room.fill(0, fill);
  if (hero) await room.seatHero(0, o.heroName ?? 'LayoutTest');
  if (before) before(room);
  if (start) {
    await room.start();
    if (policy !== null) await room.runTo(0, policy ?? (seats === 2 ? defaultPolicy : raiseThenFold(25)));
  }
  await settle(page, 1700);
  return { room, page };
}

/** The table changes what it says, and says it again. */
export async function change(room, page, patch, wait = 900) {
  room.patch = patch;
  room.resend();
  await settle(page, wait);
}

const MENU = '[data-qa="menu"], [aria-label="Menü öffnen"], [aria-label="Abrechnung öffnen"]';
export const openMenu = async (page) => {
  await press(page, MENU);
  await settle(page, 800);
};

/** The result stays on the table until the picture is taken. */
export const RESULT_STAYS = { showdownHoldMs: 60_000, showWindowMs: 60_000 };
