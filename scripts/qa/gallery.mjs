/**
 * One picture of every main screen in every supported size, for before/after comparisons and design reviews.
 *   node scripts/qa/gallery.mjs [WxH,...|all] [scene,...|all] [tag] [read]   scene "blueprint": the drawn benchmark
 * "read" also measures every text against what lies behind it, looks for buttons without a name (contrast.mjs) and for panes
 * and corners out of form (form.mjs).
 * Pictures land in <QA_OUT>/<tag>/<scene>/<WxH>.png. A page error or a missing screen fails the run.
 * The iPhone sizes keep the room of notch, Dynamic Island and home bar free as in the app (harness.mjs, IPHONE_EDGES);
 * QA_SAFE=off shows them as in a browser.
 * QA_LANES (default 3) pages work side by side; QA_DPR=2 takes the desktop sizes sharp, for pictures a person looks at.
 */
import { launch, openPage, MockRoom, BASE, SHARED_ID, riggedDeck, raiseThenFold, defaultPolicy, settle, shot } from './harness.mjs';
import { hardToRead } from './contrast.mjs';
import { outOfForm } from './form.mjs';
import { CAREER, FRIENDS, ME, member, mockSocial, NOBODY, SIGNED_IN } from './social-mock.mjs';

process.env.QA_SAFE ??= 'iphone';
const ALL_SIZES = '360x740,375x667,393x852,402x874,440x956,667x375,844x390,852x393,956x440,768x1024,1024x768,1280x720,1366x768,1440x900,1920x1080,2560x1440';
const arg = (i, all) => (!process.argv[i] || process.argv[i] === 'all' ? all : process.argv[i]);
const sizes = arg(2, ALL_SIZES).split(',').map((s) => s.split('x').map(Number));
const tag = process.argv[4] ?? 'gallery';
const measures = process.argv[5] === 'read';

const LONG = ['Maximilian-Alexan', 'Dr. Friederike W.', 'xX_RiverRat_Xx99', 'Jo', 'Wolfgang Amadeus', 'Li', 'Bartholomäus K.', 'Ann-Kathrin'].map((n) => n.slice(0, 16));
const press = async (page, selector) => {
  const el = page.locator(selector).first();
  await el.scrollIntoViewIfNeeded().catch(() => {});
  if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) await el.tap({ timeout: 6000 });
  else await el.click({ timeout: 6000 });
};
const MENU = '[data-qa="menu"], [aria-label="Menü öffnen"], [aria-label="Abrechnung öffnen"]';
const isPortrait = (page) => page.locator('[data-layout="portrait"]').count().then((n) => n > 0);

const GUEST = { account: null, providers: ['google', 'discord'] };
/** A player some weeks into the season. */
const CHALLENGES = () => ({
  seasonId: 'S1', rp: 340, competitive: { sessions: 21, hands: 612, netBb: 88.5 }, leaves: [], booked: ['qa'], keepsakes: [],
  day: { id: 'small-cards', count: 0 }, dayEndsAt: Date.now() + 9 * 3_600_000,
  week: [{ id: 'hands-100', count: 62 }, { id: 'straight-or-flush', count: 1 }, { id: 'seven-two', count: 0 }], weekEndsAt: Date.now() + 5 * 86_400_000,
  season: { pair: 31, twoPair: 17, trips: 6, straight: 5, flush: 3, fullHouse: 2, quads: 3, bluff: 4, knockout: 2, streak: 1, stamina: 9 },
});

/** Lobby page; `seed` runs in the page before the app starts. */
async function lobby(ctx, { seed, account, challenges, social } = {}) {
  const page = await ctx.open();
  await page.route('**/api/account/me', (r) => r.fulfill(account ? { json: account } : { status: 404, json: { error: 'ACCOUNTS_OFF' } }));
  await page.route('**/api/hands/week', (r) => r.fulfill({ json: { hand: { id: SHARED_ID, sentence: 'Mina trifft den Flush am River', by: 'Mina', sharedMs: 0, stickers: 4 } } }));
  await page.route('**/api/challenges', (r) => r.fulfill(challenges ? { json: challenges } : { status: 404, json: { error: 'ACCOUNTS_OFF' } }));
  await page.route('**/api/match/**', (r) => r.fulfill({ status: 404, json: { error: 'MATCH_OFF' } }));
  if (social || account?.account) await mockSocial(page, { account: account ?? undefined, ...social });
  await page.addInitScript(() => {
    localStorage.setItem('kyoto_competitive_profile_v1', JSON.stringify({ playerId: 'qa', displayName: 'Layouttest', rp: 340, sessionsPlayed: 21, handsPlayed: 612, netBbTotal: 88.5 }));
    localStorage.setItem('pokerclub:name', 'Layouttest');
  });
  if (seed) await page.addInitScript(seed);
  await page.goto(`${BASE}/`);
  await settle(page, 1300);
  return page;
}

/** Competitive with too few chips for every stake. */
async function refill(ctx, profile) {
  const page = await lobby(ctx, { seed: `localStorage.setItem('kyoto_competitive_profile_v1', '${JSON.stringify({ playerId: 'qa', displayName: 'Layouttest', bankroll: 120, sessionsPlayed: 21, handsPlayed: 612, ...profile })}')` });
  await press(page, '[data-qa="mode-competitive"]');
  await settle(page, 900);
  return page;
}

/** Table page with `seats - 1` scripted opponents; `hero: false` only watches, `start: false` deals nothing. */
async function table(ctx, { seats = 6, room: o = {}, hero = true, fill = seats - 1, start = true, policy, before, social, path = '/room/CLUB-QA234' } = {}) {
  const room = await new MockRoom({ seats, ...o }).init();
  const page = await ctx.open();
  await room.attach(page);
  if (social) await mockSocial(page, social);
  await page.goto(`${BASE}${path}`);
  await page.waitForSelector('[data-qa="seat"], [data-qa="portrait-table"], .kyoto-stage:not([data-bare])', { timeout: 15000 });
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

/** The view of the friends, with whatever waits in it. */
const friendsView = async (ctx, state) => {
  const page = await lobby(ctx, { social: { state: { ...NOBODY, ...state } } });
  await press(page, '[data-qa="friends-open"]');
  await settle(page, 900);
  return page;
};
/** The window of an opponent; `n`: which stool, counted from the first that is not the own one. */
const playerAt = async (ctx, n, options = {}) => {
  const { page } = await table(ctx, { seats: 6, social: { profile: () => ({ here: { hands: 34, won: 8 } }) }, ...options });
  const stool = page.locator('[data-qa="seat"]:not(.is-hero)').nth(n);
  if (await isPortrait(page)) await stool.tap(); else await stool.click();
  await settle(page, 700);
  return page;
};
const PARTY = { leads: true, table: null, duel: false, members: [ME, member('m2', 'Mina'), member('m3', 'Kenji', { asked: true })] };
const inParty = FRIENDS.map((f) => (f.name === 'Mina' || f.name === 'Kenji' ? { ...f, inParty: true } : f));

/** Three-card rule: `rounds` hands ago the button was at the hero; `cards` answers the question. */
const threeCardTable = async (ctx, { seats = 6, cards = 0, answers = [], wait = 1700 } = {}) => {
  const others = [['AC', 'QD', '2H'], ['8H', '8C', 'KD'], ['KS', 'TD', '3C'], ['5C', '6C', 'QC'], ['AH', '3H', '9D'], ['QS', 'JD', '2C'], ['9S', 'TS', '4C'], ['4H', '4S', 'JS']];
  const { room, page } = await table(ctx, {
    seats, policy: null,
    room: { three: true, timings: { dealChoiceMs: 60_000, discardMs: 60_000 }, decks: [riggedDeck([...others.slice(0, seats - 1), ['AD', '7S', 'AS']], ['KH', '9C', '4D', '2S', 'JC'])] },
  });
  if (cards) await room.table.handleMessage(room.pageConnId, { type: 'table:chooseDeal', cards });
  for (const seat of answers) await room.table.handleMessage(`npc-${seat}`, { type: 'game:discard', handId: room.state().handId, cardIndex: 2 });
  await settle(page, wait);
  return { room, page };
};

const SCENES = {
  'three-choice': async (ctx) => (await threeCardTable(ctx)).page,
  'three-choice-other': async (ctx) => {
    const { room, page } = await threeCardTable(ctx);
    room.patch = (st) => ({ ...st, dealerSeatIndex: 2, dealChoice: st.dealChoice && { ...st.dealChoice, seatIndex: 2, playerId: st.seats[2].playerId } });
    room.resend();
    await settle(page, 900);
    return page;
  },
  'three-cards': async (ctx) => (await threeCardTable(ctx, { cards: 3, answers: [2, 4] })).page,
  'three-cards-full': async (ctx) => (await threeCardTable(ctx, { seats: 9, cards: 3 })).page,
  'three-cards-laid': async (ctx) => {
    const { page } = await threeCardTable(ctx, { cards: 3, answers: [1, 2] });
    await press(page, '[data-qa="lay-down"] >> nth=1');
    await settle(page, 1300);
    return page;
  },
  'lobby-create-public': async (ctx) => { const page = await SCENES['lobby-create'](ctx); await press(page, '[data-qa="access-public"]'); await press(page, '[data-qa="three-on"]'); await settle(page, 500); return page; },
  'table-player': (ctx) => playerAt(ctx, 2),
  'table-player-side': (ctx) => playerAt(ctx, 0),
  'table-player-friend': (ctx) => playerAt(ctx, 4, { social: { profile: () => ({ name: 'Luzie', relation: 'friend', rivalry: { hands: 214, won: 41, lost: 30, potBb: 184, potMine: true } }), state: { ...NOBODY, friends: [{ ...FRIENDS[4], name: 'Luzie' }] } } }),
  'table-player-new': (ctx) => playerAt(ctx, 2, { social: { profile: () => ({ career: { ...CAREER, hands: 34, won: 11, played: 24, showdowns: 6, showdownsWon: 3, folds: 7, goodFolds: 7 }, here: { hands: 7, won: 2 } }) } }),
  'table-player-guest': (ctx) => playerAt(ctx, 2, { social: { account: GUEST, profile: () => ({ kind: 'guest', career: null, rp: null, league: null, here: { hands: 12, won: 2 } }) } }),
  'table-invite': async (ctx) => {
    const { page } = await table(ctx, { seats: 6, fill: 3, social: { state: { ...NOBODY, friends: FRIENDS } } });
    await press(page, '[data-qa="invite"]');
    await settle(page, 500);
    return page;
  },
  'table-notice': async (ctx) => {
    const { page } = await table(ctx, { seats: 6, social: { state: { ...NOBODY, friends: FRIENDS, invites: [{ id: 'p1', from: 'Mina', names: ['Mina', 'Kenji'], table: null, duel: false }] } } });
    return page;
  },
  'lobby-friends': (ctx) => friendsView(ctx, { friends: FRIENDS, requests: [{ id: 'r1', name: 'Paul_H', rp: 88, league: 'bronze' }], asked: [{ id: 'a1', name: 'NightOwl', rp: 903, league: 'gold' }] }),
  'lobby-friends-party': (ctx) => friendsView(ctx, { friends: inParty, party: PARTY }),
  'lobby-casual-party': (ctx) => lobby(ctx, { account: SIGNED_IN, social: { state: { ...NOBODY, friends: inParty, party: PARTY } } }),
  'lobby-friends-empty': (ctx) => friendsView(ctx, {}),
  'lobby-friends-guest': async (ctx) => { const page = await lobby(ctx, { social: { account: GUEST } }); await press(page, '[data-qa="friends-open"]'); await settle(page, 900); return page; },
  'lobby-friend-window': async (ctx) => { const page = await friendsView(ctx, { friends: FRIENDS }); await press(page, '[data-qa="friend-row"] .player-name'); await settle(page, 600); return page; },
  'lobby-friend-watch': async (ctx) => {
    const page = await lobby(ctx, { social: { state: { ...NOBODY, friends: FRIENDS }, profile: () => ({ name: 'riverqueen', relation: 'friend' }) } });
    await press(page, '[data-qa="friends-open"]');
    await settle(page, 900);
    await press(page, '[data-qa="friend-row"]:has([data-qa="row-watch"]) .player-name');
    await settle(page, 600);
    return page;
  },
  'lobby-friend-hands': async (ctx) => {
    const hands = [{ id: 'a', sentence: 'Mina trifft das Full House am River', sharedMs: 0, stickers: 3 }, { id: 'b', sentence: 'Mina blufft alle raus', sharedMs: 0, stickers: 0 }];
    const page = await lobby(ctx, { social: { state: { ...NOBODY, friends: FRIENDS }, profile: () => ({ name: 'Mina', relation: 'friend', hands, rivalry: { hands: 214, won: 41, lost: 30, potBb: 184, potMine: true } }) } });
    await press(page, '[data-qa="friends-open"]');
    await settle(page, 900);
    await press(page, '[data-qa="friend-row"] .player-name');
    await settle(page, 600);
    return page;
  },
  'lobby-ranking-window': async (ctx) => {
    const page = await lobby(ctx, { social: {} });
    await press(page, '[data-qa="mode-rangliste"]');
    await settle(page, 900);
    await page.locator('.lc-board-scroll .player-name').nth(4).click();
    await settle(page, 600);
    return page;
  },
  'lobby-notice': (ctx) => lobby(ctx, { social: { state: { ...NOBODY, friends: FRIENDS, invites: [{ id: 'p1', from: 'Mina', names: ['Mina', 'Kenji'], table: null, duel: false }] } } }),
  'lobby-casual': (ctx) => lobby(ctx),
  'lobby-own-week': async (ctx) => {
    const weeks = { last: { hands: 210, won: 40, played: 46, showdowns: 21, showdownsWon: 14, folds: 20, goodFolds: 14 }, before: { hands: 180, won: 32, played: 62, showdowns: 24, showdownsWon: 9, folds: 18, goodFolds: 12 } };
    const page = await lobby(ctx, { account: SIGNED_IN, challenges: { ...CHALLENGES(), weeks }, social: { state: NOBODY, profile: () => ({ name: 'Layouttest', weeks }) } });
    // Where "Heute" has room for one line only, the own numbers stand with the friends.
    if (await page.locator('[data-qa="today-week"]').isVisible()) await press(page, '[data-qa="today-week"]');
    else { await press(page, '[data-qa="friends-open"]'); await settle(page, 900); await press(page, '[data-qa="my-numbers"]'); }
    await settle(page, 600);
    return page;
  },
  'lobby-today': (ctx) => lobby(ctx, { account: SIGNED_IN, challenges: CHALLENGES(), social: { state: { ...NOBODY, friends: FRIENDS } } }),
  'lobby-create': async (ctx) => { const page = await lobby(ctx); await press(page, '[data-qa="casual-create-open"]'); await settle(page, 700); return page; },
  'lobby-competitive': async (ctx) => { const page = await lobby(ctx); await press(page, '[data-qa="mode-competitive"]'); await settle(page, 900); return page; },
  'lobby-refill': async (ctx) => refill(ctx, { rp: 340 }),
  'lobby-refill-ask': async (ctx) => { const page = await refill(ctx, { rp: 303 }); await press(page, '[data-qa="competitive-start"]'); await settle(page, 400); return page; },
  'lobby-refill-short': async (ctx) => { const page = await refill(ctx, { rp: 303 }); await press(page, '[data-qa="tier-aizome"]'); await settle(page, 400); return page; },
  'lobby-refill-free': async (ctx) => refill(ctx, { rp: 4 }),
  'lobby-refill-wait': async (ctx) => refill(ctx, { rp: 4, lastDailyReloadAt: Date.now() - 5 * 3_600_000 }),
  'lobby-competitive-guest': async (ctx) => { const page = await lobby(ctx, { account: GUEST }); await press(page, '[data-qa="mode-competitive"]'); await settle(page, 900); return page; },
  'lobby-casual-guest': (ctx) => lobby(ctx, { account: GUEST }),
  'lobby-challenges': async (ctx) => { const page = await lobby(ctx, { account: SIGNED_IN, challenges: CHALLENGES() }); await press(page, '[data-qa="mode-challenges"]'); await settle(page, 1100); return page; },
  'lobby-challenges-end': async (ctx) => {
    const page = await SCENES['lobby-challenges'](ctx);
    await page.evaluate(() => { for (const el of document.querySelectorAll('[data-qa="challenges"], .lc-challenges-body')) el.scrollTop = el.scrollHeight; });
    await settle(page, 300);
    return page;
  },
  'lobby-challenges-guest': async (ctx) => { const page = await lobby(ctx, { account: GUEST }); await press(page, '[data-qa="mode-challenges"]'); await settle(page, 1100); return page; },
  'lobby-ranking': async (ctx) => { const page = await lobby(ctx); await press(page, '[data-qa="mode-rangliste"]'); await settle(page, 1100); return page; },
  'lobby-shop': async (ctx) => { const page = await lobby(ctx); await press(page, '[data-qa="mode-shop"]'); await settle(page, 1100); return page; },
  'lobby-tryon': async (ctx) => { const page = await lobby(ctx); await press(page, '[data-qa="mode-shop"]'); await settle(page, 700); await press(page, '[data-qa^="set-open-"]'); await settle(page, 1300); return page; },
  'lobby-rims': async (ctx) => {
    const page = await lobby(ctx, { account: SIGNED_IN, challenges: { ...CHALLENGES(), keepsakes: ['rim_bronze', 'rim_silber'] } });
    await press(page, '[data-qa="mode-shop"]');
    await page.locator('[data-qa="equip-rim-default"]').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await settle(page, 1100);
    return page;
  },
  'lobby-rim-tryon': async (ctx) => { const page = await SCENES['lobby-rims'](ctx); await press(page, '[data-qa="equip-rim-rim_diamant"]'); await settle(page, 900); return page; },
  'lobby-account': async (ctx) => { const page = await lobby(ctx, { account: GUEST }); await press(page, '[data-qa="account"]'); await settle(page, 900); return page; },
  'lobby-account-in': async (ctx) => {
    const page = await lobby(ctx, { account: { ...SIGNED_IN, providers: ['apple', 'google', 'discord'] }, seed: () => Object.defineProperty(Notification, 'permission', { get: () => 'default' }) });
    await press(page, '[data-qa="account"]');
    await settle(page, 900);
    return page;
  },
  'lobby-summary': async (ctx) => {
    const page = await lobby(ctx, { seed: () => sessionStorage.setItem('kyoto_comp_summary', JSON.stringify({
      settlement: { roomCode: 'COMP-BASALT-QA234', tierId: 'basalt', reason: 'leave', buyInTotal: 1500, payoutChips: 2380, netChips: 880, activeHandsPlayed: 24, requiredActiveHands: 18, commitmentFulfilled: true, escrowRp: 18, escrowForfeited: 0, rpDeduction: 0, rpDelta: 18, penaltyApplied: false, severity: 'none', strikeCount: 0, newLockDurationMs: 0 },
      rpBefore: 340, rpAfter: 358, bankrollAfter: 10880, lockedUntil: null })) });
    await settle(page, 1500);
    return page;
  },
  'lobby-summary-challenges': async (ctx) => {
    const page = await lobby(ctx, { seed: () => sessionStorage.setItem('kyoto_comp_summary', JSON.stringify({
      settlement: { roomCode: 'COMP-BASALT-QA234', tierId: 'basalt', reason: 'leave', buyInTotal: 1500, payoutChips: 2380, netChips: 880, activeHandsPlayed: 24, requiredActiveHands: 18, commitmentFulfilled: true, escrowRp: 18, escrowForfeited: 0, rpDeduction: 0, rpDelta: 18, penaltyApplied: false, severity: 'none', strikeCount: 0, newLockDurationMs: 0 },
      rpBefore: 340, rpAfter: 367, challengeRp: 9, bankrollAfter: 10880, lockedUntil: null })) });
    await settle(page, 3200);
    return page;
  },
  'lobby-summary-league': async (ctx) => {
    const page = await lobby(ctx, { seed: () => sessionStorage.setItem('kyoto_comp_summary', JSON.stringify({
      settlement: { roomCode: 'COMP-BASALT-QA234', tierId: 'basalt', reason: 'leave', buyInTotal: 1500, payoutChips: 2380, netChips: 880, activeHandsPlayed: 24, requiredActiveHands: 18, commitmentFulfilled: true, escrowRp: 18, escrowForfeited: 0, rpDeduction: 0, rpDelta: 28, penaltyApplied: false, severity: 'none', strikeCount: 0, newLockDurationMs: 0, account: { rpBefore: 285, rpAfter: 313, challengeRp: 0 } },
      rpBefore: 285, rpAfter: 313, bankrollAfter: 10880, lockedUntil: null })) });
    await settle(page, 3200);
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
  'table-ranked-watch': (ctx) => table(ctx, { hero: false, fill: 5, policy: null, room: { patch: (s) => { Object.assign(s.config, { mode: 'competitive', competitiveTierId: 'basalt' }); return s; } } }).then((t) => t.page),
  /** The own seat at a table of Competitive, with the count of the hands that are due. */
  'table-ranked': async (ctx) => {
    const { page } = await table(ctx, { room: { patch: (s) => {
      Object.assign(s.config, { mode: 'competitive', competitiveTierId: 'basalt' });
      if (s.seats[0]) s.seats[0].competitive = { sessionBuyInTotal: 1000, sessionBestNetChips: 0, activeHandsPlayed: 7, requiredActiveHands: 18, commitmentFulfilled: false, escrowRp: 4, kickVotes: [] };
      return s;
    } } });
    await press(page, '[data-qa="orbit-status"]');
    await settle(page, 300);
    return page;
  },
  /** A tournament says beside the blinds when they rise. */
  'table-tournament': async (ctx) => {
    const { room, page } = await table(ctx);
    room.patch = (st) => ({ ...st, tournament: { level: 3, nextLevelAt: room.clock + 260_000, field: 6, places: [], over: false } });
    room.resend();
    await settle(page, 600);
    return page;
  },
  'table-paused': async (ctx) => {
    const { room, page } = await table(ctx);
    room.patch = (st) => ({ ...st, isPaused: true });
    room.resend();
    await settle(page, 600);
    return page;
  },
  'table-9': (ctx) => table(ctx, { seats: 9 }).then((t) => t.page),
  /** Every league rim around one table, one with a frame and one with a badge on top. */
  'table-rims': async (ctx) => {
    const { page, room } = await table(ctx, { seats: 7, start: false, before: (room) => {
      const rims = ['rim_silber', 'rim_bronze', 'rim_gold', 'rim_platin', 'rim_diamant', 'rim_meister', undefined];
      room.table.debugServerState().seats.forEach((s, i) => { if (rims[i]) s.rim = rims[i]; });
      room.table.debugServerState().seats[2].frame = 'frame_vermilion';
      room.table.debugServerState().seats[4].badge = 'badge_royal_flush';
    } });
    // Something has to happen before the table sends the new stools.
    await room.start();
    await settle(page, 1700);
    return page;
  },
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
    await room.shoveAll();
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
  /** The hero takes the pot with a flush; the hand fills a stage and brings the week forward. */
  'table-challenge': async (ctx) => {
    const deck = riggedDeck([['KS', 'QC'], ['8H', '8C'], ['JS', 'TC'], ['5C', '6C'], ['4S', '3S'], ['AD', '9D']], ['KD', '6D', '2D', 'TS', '4H']);
    const { page, room } = await table(ctx, { seats: 6, room: { decks: [deck], timings: { showdownHoldMs: 60000, showWindowMs: 60000 } }, policy: null });
    for (let k = 0; k < 40 && room.state().activeSeatIndex !== null; k++) {
      const st = await room.runTo(0, (now, seat) => (now.street === 'preflop' && seat.seatIndex > 2 && seat.currentBet < now.currentHighBet ? ['fold'] : defaultPolicy(now, seat)));
      if (st.activeSeatIndex !== 0) break;
      const act = st.street === 'river' ? { action: 'bet', amount: 40 } : { action: defaultPolicy(st, st.seats[0])[0] };
      await room.table.handleMessage(room.pageConnId, { type: 'game:action', handId: st.handId, actionSeq: st.actionSeq, ...act });
    }
    await page.waitForSelector('[data-qa="winner-line"]', { timeout: 20000 });
    room.pageConns.get(room.pageConnId).send(JSON.stringify({ type: 'challenge:steps', handId: room.state().handId, steps: [{ name: 'Flush', count: 3, goal: 3, rp: 5 }, { name: 'Gewinne drei Hände', count: 2, goal: 3, rp: 0 }] }));
    await settle(page, 2600);
    return page;
  },
  /** Everything a stool can wear at once, on the green table, with bets of nine chip sets and names of full length. */
  'table-dressed': async (ctx) => {
    const wear = {
      rim: ['rim_silber', 'rim_bronze', 'rim_gold', 'rim_platin', 'rim_diamant', 'rim_meister'], frame: ['frame_bamboo', 'frame_vermilion', 'frame_indigo_ink', 'frame_copper'],
      chips: [undefined, 'chips_copper_ivory', 'chips_pearl', 'chips_snow', 'chips_sumi_lacquer'], badge: ['badge_royal_flush', undefined, 'badge_tea_master', undefined, 'badge_origami'],
      title: [undefined, 'title_night_owl', undefined, 'title_quiet_shark'],
    };
    const { page } = await table(ctx, { seats: 9, room: extremeRoom, policy: raiseThenFold(1000000), before: (room) => {
      room.table.debugServerState().seats.forEach((s, i) => { for (const [slot, looks] of Object.entries(wear)) { const look = looks[i % looks.length]; if (look) s[slot] = look; } });
      room.patch = (st) => ({ ...st, config: { ...st.config, tableSkinId: 'table_heritage_green' } });
    } });
    return page;
  },
  'table-lost': async (ctx) => {
    const { page, room } = await table(ctx, { seats: 6 });
    await page.routeWebSocket(/\/parties\/main\//, (ws) => ws.close({ code: 1006 }));
    room.pageConns.get(room.pageConnId).close({ code: 1012 });
    await settle(page, 2600);
    return page;
  },
  'table-gone': async (ctx) => {
    const page = await ctx.open();
    await page.routeWebSocket(/\/parties\/main\//, (ws) => ws.close({ code: 1013, reason: 'room full' }));
    await page.goto(`${BASE}/room/CLUB-QA234`);
    await settle(page, 1600);
    return page;
  },
  /** The first explanation of Floppy, before the first decision of a new player. */
  'table-floppy': async (ctx) => {
    const page = await ctx.open({ floppy: 'explains' });
    const room = await new MockRoom({ seats: 6, decks: [riggedDeck([['KS', 'QC'], ['8H', '8C'], ['JS', 'TC'], ['5C', '6C'], ['4S', '3S'], ['7D', '7S']], ['KH', '7C', '4D', '2S', 'JC'])] }).init();
    await page.addInitScript(() => localStorage.setItem('pokerclub:croupier', JSON.stringify({ hands: 0, understood: false, seen: [], on: true })));
    await room.attach(page);
    await page.goto(`${BASE}/room/CLUB-QA234`);
    await page.waitForSelector('.kyoto-stage:not([data-bare]), [data-qa="portrait-table"]', { timeout: 15000 });
    await room.fill(0, 5);
    await room.seatHero(0, 'Pia');
    await room.start();
    await page.waitForSelector('.croupier-note', { timeout: 15000 });
    await settle(page, 1500);
    return page;
  },
  ...Object.fromEntries(['host', 'guest', 'asked'].map((who) => [`table-rebuy-${who}`, async (ctx) => {
    const { page, room } = await table(ctx);
    room.patch = (s) => {
      const i = s.seats.findIndex((x) => x?.holeCards);
      const at = i < 0 ? 0 : i;
      s.seats[at] = { ...s.seats[at], stack: 0, hasCards: false, holeCards: null, status: 'folded', isHost: who === 'host' };
      if (who === 'asked') s.pendingRebuys = [{ playerId: s.seats[at].playerId, name: s.seats[at].name, amount: 1000 }];
      return s;
    };
    room.resend();
    await settle(page, 800);
    return page;
  }])),
  'lobby-ready': async (ctx) => {
    const page = await SCENES['lobby-create'](ctx);
    await page.route('**/parties/main/CLUB-*', (r) => r.fulfill({ json: { configured: true, seatsTaken: 0 } }));
    await press(page, '[data-qa="casual-create"]');
    await page.waitForSelector('[data-qa="casual-enter"]');
    await settle(page, 700);
    return page;
  },
  'lobby-create-more': async (ctx) => { const page = await SCENES['lobby-create'](ctx); await press(page, '[data-qa="setup-more"]'); await settle(page, 500); return page; },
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
  await page.goto(new URL('../../preview/modernisierung/entwurf-b.html', import.meta.url).href);
  await settle(page, 400);
  return page;
};

/** A page that never answers fails its own scene, not the whole run. */
const inTime = (step) => Promise.race([step, new Promise((_, no) => { setTimeout(() => no(new Error('no answer within 45 s')), 45_000).unref(); })]);

const wanted = arg(3, Object.keys(SCENES).join(',')).split(',');
const jobs = wanted.flatMap((name) => sizes.map(([w, h]) => ({ name, w, h })));
const fails = [];
const browser = await launch();
async function lane() {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const { name, w, h } = job;
    const id = `${w}x${h}`;
    const pages = [];
    const ctx = { id, open: async (more = {}) => { const p = await openPage(browser, { w, h, dpr: Number(process.env.QA_DPR) || (w > 1000 ? 1 : 2), ...more }); pages.push(p); return p; } };
    try {
      const page = await inTime({ ...SCENES, blueprint }[name](ctx));
      await inTime(shot(page, `${tag}/${name}/${id}`));
      if (measures) fails.push(...[...(await inTime(hardToRead(page))), ...(await inTime(outOfForm(page)))].map((line) => `${name} ${id}: ${line}`));
      const errors = page.errors.filter((e) => !/404/.test(e));
      if (errors.length) fails.push(`${name} ${id}: ${errors[0].slice(0, 160)}`);
    } catch (e) {
      fails.push(`${name} ${id}: ${String(e).split('\n')[0].slice(0, 200)}`);
      if (pages[0]) await shot(pages[0], `${tag}/${name}/${id}-FAILED`).catch(() => {});
    }
    for (const p of pages) await inTime(p.context().close()).catch(() => fails.push(`${name} ${id}: the page does not close`));
  }
}
await Promise.all(Array.from({ length: Number(process.env.QA_LANES ?? 3) }, lane));
await browser.close();
for (const f of fails) console.log(`FAIL ${f}`);
console.log(fails.length ? `\n${fails.length} FAILED` : `\n${wanted.length} screens in ${sizes.length} sizes taken`);
process.exit(fails.length ? 1 : 0);
