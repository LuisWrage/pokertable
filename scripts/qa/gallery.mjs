/**
 * One picture of every main screen in every supported size, for before/after comparisons and design reviews.
 *   node scripts/qa/gallery.mjs [WxH,...|all] [scene,...|all] [tag]        scene "blueprint": the drawn benchmark
 * Pictures land in <QA_OUT>/<tag>/<scene>/<WxH>.png. A page error or a missing screen fails the run.
 * QA_LANES (default 3) pages work side by side.
 */
import { launch, openPage, MockRoom, BASE, riggedDeck, raiseThenFold, defaultPolicy, settle, shot } from './harness.mjs';

const ALL_SIZES = '360x740,375x667,393x852,402x874,440x956,667x375,844x390,852x393,956x440,768x1024,1024x768,1280x720,1366x768,1440x900,1920x1080,2560x1440';
const arg = (i, all) => (!process.argv[i] || process.argv[i] === 'all' ? all : process.argv[i]);
const sizes = arg(2, ALL_SIZES).split(',').map((s) => s.split('x').map(Number));
const tag = process.argv[4] ?? 'gallery';

const LONG = ['Maximilian-Alexan', 'Dr. Friederike W.', 'xX_RiverRat_Xx99', 'Jo', 'Wolfgang Amadeus', 'Li', 'Bartholomäus K.', 'Ann-Kathrin'].map((n) => n.slice(0, 16));
const press = async (page, selector) => {
  const el = page.locator(selector).first();
  await el.scrollIntoViewIfNeeded().catch(() => {});
  if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) await el.tap({ timeout: 6000 });
  else await el.click({ timeout: 6000 });
};
const MENU = '[data-qa="menu"], [aria-label="Menü öffnen"], [aria-label="Abrechnung öffnen"]';
const isPortrait = (page) => page.locator('[data-layout="portrait"]').count().then((n) => n > 0);

/** Lobby page; `seed` runs in the page before the app starts. */
async function lobby(ctx, { seed, account } = {}) {
  const page = await ctx.open();
  await page.route('**/api/account/me', (r) => r.fulfill(account ? { json: account } : { status: 404, json: { error: 'ACCOUNTS_OFF' } }));
  await page.route('**/api/match/**', (r) => r.fulfill({ status: 404, json: { error: 'MATCH_OFF' } }));
  await page.addInitScript(() => {
    localStorage.setItem('kyoto_competitive_profile_v1', JSON.stringify({ playerId: 'qa', displayName: 'Layouttest', rp: 340, sessionsPlayed: 21, handsPlayed: 612, netBbTotal: 88.5 }));
    localStorage.setItem('pokerclub:name', 'Layouttest');
  });
  if (seed) await page.addInitScript(seed);
  await page.goto(`${BASE}/`);
  await settle(page, 1300);
  return page;
}

/** Table page with `seats - 1` scripted opponents; `hero: false` only watches, `start: false` deals nothing. */
async function table(ctx, { seats = 6, room: o = {}, hero = true, fill = seats - 1, start = true, policy, before, path = '/room/CLUB-QA234' } = {}) {
  const room = await new MockRoom({ seats, ...o }).init();
  const page = await ctx.open();
  await room.attach(page);
  await page.goto(`${BASE}${path}`);
  await page.waitForSelector('[data-qa="seat"], [data-qa="portrait-table"], .kyoto-stage', { timeout: 15000 });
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

const extremeRoom = { names: LONG, heroName: 'Konstantin-Emil', stack: 1250000, sb: 5000, bb: 10000 };
/** Nine different stacks, everybody all-in: a main pot and eight side pots. */
const nineAllIn = {
  seats: 9,
  room: {
    ...extremeRoom,
    decks: [riggedDeck([['AC', 'KD'], ['8H', '8C'], ['KS', 'TD'], ['5C', '6C'], ['AH', '3H'], ['QS', 'JD'], ['9S', 'TS'], ['4H', '4S'], ['7D', '7S']], ['7H', '9C', '4D', '2S', '7C'])],
    timings: { showdownHoldMs: 60000, showWindowMs: 60000 },
  },
  before: (room) => {
    room.table.debugServerState().seats.forEach((s, i) => { s.stack = [1250000, 90000, 1140000, 310000, 640000, 55000, 1250000, 480000, 820000][i]; });
  },
  policy: null,
};
const shove = (st, seat) => (st.currentHighBet >= seat.stack + seat.currentBet ? ['call'] : ['allin']);

const SCENES = {
  'lobby-casual': (ctx) => lobby(ctx),
  'lobby-create': async (ctx) => { const page = await lobby(ctx); await press(page, '[data-qa="casual-create-open"]'); await settle(page, 700); return page; },
  'lobby-competitive': async (ctx) => { const page = await lobby(ctx); await press(page, '[data-qa="mode-competitive"]'); await settle(page, 900); return page; },
  'lobby-ranking': async (ctx) => { const page = await lobby(ctx); await press(page, '[data-qa="mode-rangliste"]'); await settle(page, 1100); return page; },
  'lobby-shop': async (ctx) => { const page = await lobby(ctx); await press(page, '[data-qa="mode-shop"]'); await settle(page, 1100); return page; },
  'lobby-tryon': async (ctx) => { const page = await lobby(ctx); await press(page, '[data-qa="mode-shop"]'); await settle(page, 700); await press(page, '[data-qa^="set-open-"]'); await settle(page, 1300); return page; },
  'lobby-account': async (ctx) => { const page = await lobby(ctx, { account: { account: null, providers: ['google', 'discord'] } }); await press(page, '[data-qa="account"]'); await settle(page, 900); return page; },
  'lobby-summary': async (ctx) => {
    const page = await lobby(ctx, { seed: () => sessionStorage.setItem('kyoto_comp_summary', JSON.stringify({
      settlement: { roomCode: 'COMP-BASALT-QA234', tierId: 'basalt', reason: 'leave', buyInTotal: 1500, payoutChips: 2380, netChips: 880, activeHandsPlayed: 14, requiredActiveHands: 6, commitmentFulfilled: true, escrowRp: 18, escrowForfeited: 0, rpDeduction: 0, rpDelta: 18, penaltyApplied: false, severity: 'none', strikeCount: 0, newLockDurationMs: 0 },
      rpBefore: 340, rpAfter: 358, bankrollAfter: 10880, lockedUntil: null })) });
    await settle(page, 1500);
    return page;
  },
  privacy: async (ctx) => { const page = await ctx.open(); await page.goto(`${BASE}/datenschutz.html`); await settle(page, 300); return page; },
  'table-join': async (ctx) => {
    const { page } = await table(ctx, { hero: false, fill: 2, start: false });
    await press(page, (await isPortrait(page)) ? '[data-qa="quick-seat"]' : '[data-qa="empty-seat"]');
    await settle(page, 600);
    return page;
  },
  'table-waiting': (ctx) => table(ctx, { fill: 0, start: false }).then((t) => t.page),
  'table-2': (ctx) => table(ctx, { seats: 2 }).then((t) => t.page),
  'table-6': (ctx) => table(ctx, { seats: 6 }).then((t) => t.page),
  'table-9': (ctx) => table(ctx, { seats: 9 }).then((t) => t.page),
  'table-raise': async (ctx) => {
    const { page } = await table(ctx, { seats: 6 });
    if (await page.locator('[data-qa="col-more"]').isVisible().catch(() => false)) await press(page, '[data-qa="col-more"]');
    else if (await isPortrait(page)) await press(page, '[data-qa="action-dock"] button:last-child');
    await settle(page, 700);
    return page;
  },
  'table-preaction': async (ctx) => {
    const { page, room } = await table(ctx, { seats: 6, policy: null });
    await room.runTo(4, raiseThenFold(25));
    await settle(page, 900);
    return page;
  },
  'table-extreme': (ctx) => table(ctx, { seats: 9, room: extremeRoom, policy: raiseThenFold(1000000) }).then((t) => t.page),
  'table-allin-9': async (ctx) => {
    const { page, room } = await table(ctx, nineAllIn);
    for (let k = 0; k < 12 && room.state().activeSeatIndex !== null; k++) {
      const st = room.state();
      const seat = st.seats[st.activeSeatIndex];
      const [action] = shove(st, seat);
      if (seat.seatIndex === 0) await room.table.handleMessage(room.pageConnId, { type: 'game:action', handId: st.handId, actionSeq: st.actionSeq, action });
      else await room.npcAct(seat.seatIndex, action);
    }
    await settle(page, 1500);
    await shot(page, `${tag}/table-allin-9-bets/${ctx.id}`);
    await page.waitForFunction(() => document.querySelector('[data-qa="winner"], [data-qa="winner-line"]'), null, { timeout: 20000 });
    await settle(page, 2600);
    return page;
  },
  'table-foldwin': async (ctx) => {
    const { page, room } = await table(ctx, { seats: 6, room: { timings: { showdownHoldMs: 60000, showWindowMs: 60000 } }, policy: () => ['fold'] });
    const st = room.state();
    if (st.activeSeatIndex === 0) await room.table.handleMessage(room.pageConnId, { type: 'game:action', handId: st.handId, actionSeq: st.actionSeq, action: 'raise', amount: 40 });
    await room.runTo(0, () => ['fold']);
    await settle(page, 2600);
    return page;
  },
  'table-menu': async (ctx) => { const { page } = await table(ctx); await press(page, MENU); await settle(page, 800); return page; },
  'table-host': async (ctx) => {
    const { page, room } = await table(ctx, { hero: false, fill: 0, start: false });
    await room.seatHero(0);
    for (let i = 1; i < 6; i++) await room.addNpc(i);
    await room.start();
    await room.runTo(0, raiseThenFold(25));
    await settle(page, 1200);
    if (await page.locator('[aria-label="Host-Steuerung öffnen"]').isVisible().catch(() => false)) await press(page, '[aria-label="Host-Steuerung öffnen"]');
    else { await press(page, MENU); await settle(page, 600); await press(page, '[data-qa="mobile-host"]'); }
    await settle(page, 800);
    return page;
  },
  'table-stickers': async (ctx) => { const { page } = await table(ctx); await press(page, '[data-qa="sticker-trigger"], [data-qa="seat"].is-hero'); await settle(page, 900); return page; },
  'table-password': async (ctx) => {
    const page = await ctx.open();
    await page.routeWebSocket(/\/parties\/main\//, (ws) => { ws.send(JSON.stringify({ type: 'error', code: 'PASSWORD_REQUIRED', message: 'Passwort nötig.' })); ws.onMessage(() => {}); });
    await page.goto(`${BASE}/room/CLUB-QA234`);
    await settle(page, 1200);
    return page;
  },
};

/** The drawn benchmark of the table (.claude/rules/kyoto-visual-lock.md), to lay beside the real one. Not part of "all". */
const blueprint = async (ctx) => {
  const page = await ctx.open();
  await page.goto(new URL('../../preview/kyoto-indigo-live-blueprint.html', import.meta.url).href);
  await settle(page, 400);
  return page;
};

const wanted = arg(3, Object.keys(SCENES).join(',')).split(',');
const jobs = wanted.flatMap((name) => sizes.map(([w, h]) => ({ name, w, h })));
const fails = [];
const browser = await launch();
async function lane() {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const { name, w, h } = job;
    const id = `${w}x${h}`;
    const pages = [];
    const ctx = { id, open: async () => { const p = await openPage(browser, { w, h, dpr: w > 1000 ? 1 : 2 }); pages.push(p); return p; } };
    try {
      const page = await { ...SCENES, blueprint }[name](ctx);
      await shot(page, `${tag}/${name}/${id}`);
      const errors = page.errors.filter((e) => !/404/.test(e));
      if (errors.length) fails.push(`${name} ${id}: ${errors[0].slice(0, 160)}`);
    } catch (e) {
      fails.push(`${name} ${id}: ${String(e).split('\n')[0].slice(0, 200)}`);
      if (pages[0]) await shot(pages[0], `${tag}/${name}/${id}-FAILED`).catch(() => {});
    }
    for (const p of pages) await p.context().close();
  }
}
await Promise.all(Array.from({ length: Number(process.env.QA_LANES ?? 3) }, lane));
await browser.close();
for (const f of fails) console.log(`FAIL ${f}`);
console.log(fails.length ? `\n${fails.length} FAILED` : `\n${wanted.length} screens in ${sizes.length} sizes taken`);
process.exit(fails.length ? 1 : 0);
