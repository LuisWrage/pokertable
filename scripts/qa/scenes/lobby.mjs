/** The lobby: every view, what waits, what is empty and what goes wrong. */
import { settle } from '../harness.mjs';
import { CAREER, FRIENDS, ME, member, NOBODY, SIGNED_IN } from '../social-mock.mjs';
import { inHours, lobby, lobbyAt, never, NOW, press, scrollToEnd } from './kit.mjs';

export const GUEST = { account: null, providers: ['google', 'discord'] };
/** A player some weeks into the season. */
const CHALLENGES = {
  seasonId: 'S1', rp: 340, competitive: { sessions: 21, hands: 612, netBb: 88.5 }, leaves: [], booked: ['qa'], keepsakes: [],
  day: { id: 'small-cards', count: 0 }, dayEndsAt: inHours(9),
  week: [{ id: 'hands-100', count: 62 }, { id: 'straight-or-flush', count: 1 }, { id: 'seven-two', count: 0 }], weekEndsAt: inHours(5 * 24),
  season: { pair: 31, twoPair: 17, trips: 6, straight: 5, flush: 3, fullHouse: 2, quads: 3, bluff: 4, knockout: 2, streak: 1, stamina: 9 },
};
const RIVALRY = { hands: 214, won: 41, lost: 30, potBb: 184, potMine: true };
const INVITED = { ...NOBODY, friends: FRIENDS, invites: [{ id: 'p1', from: 'Mina', names: ['Mina', 'Kenji'], table: null, duel: false }] };
const PARTY = { leads: true, table: null, duel: false, members: [ME, member('m2', 'Mina'), member('m3', 'Kenji', { asked: true })] };
const inParty = FRIENDS.map((f) => (f.name === 'Mina' || f.name === 'Kenji' ? { ...f, inParty: true } : f));

/** The view of the friends, with whatever waits in it. */
const friendsView = (ctx, state, more = {}) => lobbyAt(ctx, '[data-qa="friends-open"]', { social: { state: { ...NOBODY, ...state }, ...more } });
const tableSetup = (ctx, options) => lobbyAt(ctx, '[data-qa="casual-create-open"]', options, 700);
const joinByCode = async (ctx, typed, options) => {
  const page = await lobbyAt(ctx, '[data-qa="casual-join-open"]', options, 500);
  if (!typed) return page;
  await page.fill('#lobby-join', typed);
  await press(page, '[data-qa="casual-join"]');
  await page.waitForSelector('[data-qa="join-error"]');
  await settle(page, 400);
  return page;
};
const competitive = (ctx, options) => lobbyAt(ctx, '[data-qa="mode-competitive"]', options);
/** Competitive with too few chips for every stake. */
const refill = (ctx, profile) => competitive(ctx, { profile: { bankroll: 120, ...profile } });
/** Competitive with the search for a table behind it; `request`: its answer to somebody who wants a seat. */
const search = (ctx, { full = false, request } = {}) => {
  const waitMs = full ? 45_000 : 0;
  const tables = [{ roomCode: 'COMP-AIZOME-MPQ7K2PX', freeSeats: full ? 0 : 2, players: full ? 6 : 4, humans: 1, avgRating: 1210, waitMs }];
  return competitive(ctx, { routes: {
    '**/api/match/**': (r) => r.fulfill({ json: { ok: true } }),
    '**/api/match/list**': (r) => r.fulfill({ json: { tables, freeSeats: full ? 0 : 2, existingWaitMs: waitMs, freshWaitMs: 8000, occupancyPct: 66.67 } }),
    '**/api/match/request**': (r) => r.fulfill({ json: request }),
  } });
};
/** The round that just ended, as the table hands it to the lobby. */
const summary = async (ctx, { settlement, wait = 3200, ...more } = {}) => {
  const ended = {
    settlement: {
      roomCode: 'COMP-BASALT-QA234', tierId: 'basalt', reason: 'leave', buyInTotal: 1500, payoutChips: 2380, netChips: 880, activeHandsPlayed: 24, requiredActiveHands: 18, commitmentFulfilled: true,
      escrowRp: 18, escrowForfeited: 0, rpDeduction: 0, rpDelta: 18, penaltyApplied: false, severity: 'none', strikeCount: 0, newLockDurationMs: 0, ...settlement,
    },
    rpBefore: 340, rpAfter: 358, bankrollAfter: 10880, lockedUntil: null, ...more,
  };
  const page = await lobby(ctx, { seed: `sessionStorage.setItem('kyoto_comp_summary', ${JSON.stringify(JSON.stringify(ended))})` });
  await settle(page, wait);
  return page;
};
const account = (ctx, options, wait) => lobbyAt(ctx, '[data-qa="account"]', options, wait);
const challenges = (ctx, options) => lobbyAt(ctx, '[data-qa="mode-challenges"]', options, 1100);
const atelier = (ctx, options, wait = 1100) => lobbyAt(ctx, '[data-qa="mode-shop"]', options, wait);

export const LOBBY = {
  // ---- Casual ----
  'lobby-casual': (ctx) => lobby(ctx),
  'lobby-casual-guest': (ctx) => lobby(ctx, { account: GUEST }),
  'lobby-no-name': (ctx) => lobby(ctx, { account: GUEST, name: null }),
  'lobby-casual-party': (ctx) => lobby(ctx, { account: SIGNED_IN, social: { state: { ...NOBODY, friends: inParty, party: PARTY } } }),
  'lobby-today': (ctx) => lobby(ctx, { account: SIGNED_IN, challenges: CHALLENGES, social: { state: { ...NOBODY, friends: FRIENDS } } }),
  'lobby-notice': (ctx) => lobby(ctx, { social: { state: INVITED } }),
  'lobby-public-searching': (ctx) => lobbyAt(ctx, '[data-qa="casual-public"]', { routes: { '**/api/match/watch': never } }, 500),
  'lobby-public-error': (ctx) => lobbyAt(ctx, '[data-qa="casual-public"]', { routes: { '**/api/match/watch': (r) => r.fulfill({ status: 500, json: { error: 'SERVER_ERROR' } }) } }, 1500),
  'lobby-create': (ctx) => tableSetup(ctx),
  'lobby-create-public': async (ctx) => {
    const page = await tableSetup(ctx);
    await press(page, '[data-qa="access-public"]');
    await press(page, '[data-qa="three-on"]');
    await settle(page, 500);
    return page;
  },
  'lobby-create-more': async (ctx) => {
    const page = await tableSetup(ctx);
    await press(page, '[data-qa="setup-more"]');
    await settle(page, 500);
    return page;
  },
  'lobby-create-later': async (ctx) => {
    const page = await tableSetup(ctx, { name: null });
    await press(page, '[data-qa="start-later"]');
    await settle(page, 600);
    return page;
  },
  'lobby-create-tournament': async (ctx) => {
    const page = await tableSetup(ctx);
    await press(page, '[data-qa="game-tournament"]');
    await settle(page, 600);
    return page;
  },
  /** The own table is open; the page draws the same code every time. */
  'lobby-created': async (ctx) => {
    const page = await tableSetup(ctx, {
      seed: () => { crypto.getRandomValues = (into) => into.map((_, i) => 37 * i + 11); },
      routes: { '**/parties/**': (r) => r.fulfill({ json: { ok: true } }) },
    });
    await press(page, '[data-qa="casual-create"]');
    await page.waitForSelector('[data-qa="casual-created"]');
    await settle(page, 700);
    return page;
  },
  'lobby-join': (ctx) => joinByCode(ctx),
  'lobby-join-recent': (ctx) => joinByCode(ctx, null, { seed: `localStorage.setItem('pokerclub:recent-rooms', '${JSON.stringify([{ code: 'CLUB-AB234', label: '5 / 10 · 6 Plätze', at: NOW }, { code: 'CLUB-7KM4P', label: 'Turnier · 9 Plätze', at: NOW }])}')` }),
  'lobby-join-wrong': (ctx) => joinByCode(ctx, 'HALLO DU'),
  'lobby-join-unknown': (ctx) => joinByCode(ctx, 'CLUB-AB234', { routes: { '**/parties/**': (r) => r.fulfill({ json: { configured: false, seatsTaken: 0 } }) } }),

  // ---- Competitive ----
  'lobby-competitive': (ctx) => competitive(ctx),
  'lobby-competitive-guest': (ctx) => competitive(ctx, { account: GUEST }),
  'lobby-competitive-locked': (ctx) => competitive(ctx, { profile: { competitiveLockedUntil: NOW + 252_000 } }),
  'lobby-search': (ctx) => search(ctx),
  'lobby-search-waiting': async (ctx) => {
    const page = await search(ctx, { full: true, request: { status: 'waiting', roomCode: 'COMP-AIZOME-MPQ7K2PX', waitMs: 45_000, reason: 'seat_after_hand' } });
    await press(page, '[data-qa="competitive-start"]');
    await page.waitForSelector('[data-qa="match-cancel"]');
    await settle(page, 400);
    return page;
  },
  'lobby-search-broken': async (ctx) => {
    const page = await search(ctx, { request: { error: 'SERVER_ERROR' } });
    await press(page, '[data-qa="competitive-start"]');
    await page.waitForSelector('[data-qa="match-status"]:has-text("noch einmal")');
    // It asks three times before it gives up.
    await settle(page, 4200);
    return page;
  },
  'lobby-refill': (ctx) => refill(ctx, { rp: 340 }),
  'lobby-refill-ask': async (ctx) => { const page = await refill(ctx, { rp: 303 }); await press(page, '[data-qa="competitive-start"]'); await settle(page, 400); return page; },
  'lobby-refill-short': async (ctx) => { const page = await refill(ctx, { rp: 303 }); await press(page, '[data-qa="tier-aizome"]'); await settle(page, 400); return page; },
  'lobby-refill-free': (ctx) => refill(ctx, { rp: 4 }),
  'lobby-refill-wait': (ctx) => refill(ctx, { rp: 4, lastDailyReloadAt: inHours(-5) }),
  'lobby-summary': (ctx) => summary(ctx, { wait: 1500 }),
  'lobby-summary-challenges': (ctx) => summary(ctx, { rpAfter: 367, challengeRp: 9 }),
  'lobby-summary-league': (ctx) => summary(ctx, { settlement: { rpDelta: 28, account: { rpBefore: 285, rpAfter: 313, challengeRp: 0 } }, rpBefore: 285, rpAfter: 313 }),

  // ---- Challenges and ranking ----
  'lobby-challenges': (ctx) => challenges(ctx, { account: SIGNED_IN, challenges: CHALLENGES }),
  'lobby-challenges-end': async (ctx) => {
    const page = await LOBBY['lobby-challenges'](ctx);
    await page.evaluate(() => { for (const el of document.querySelectorAll('[data-qa="challenges"], .lc-challenges-body')) el.scrollTop = el.scrollHeight; });
    await settle(page, 300);
    return page;
  },
  'lobby-challenges-guest': (ctx) => challenges(ctx, { account: GUEST }),
  'lobby-challenges-loading': (ctx) => challenges(ctx, { account: SIGNED_IN, routes: { '**/api/challenges': never } }),
  'lobby-challenges-off': (ctx) => challenges(ctx, { account: SIGNED_IN, routes: { '**/api/challenges': (r) => r.abort() } }),
  'lobby-ranking': (ctx) => lobbyAt(ctx, '[data-qa="mode-rangliste"]', {}, 1100),
  'lobby-ranking-window': async (ctx) => {
    const page = await lobbyAt(ctx, '[data-qa="mode-rangliste"]', { social: {} });
    await page.locator('.lc-board-scroll .player-name').nth(4).click();
    await settle(page, 600);
    return page;
  },

  // ---- Friends ----
  'lobby-friends': (ctx) => friendsView(ctx, { friends: FRIENDS, requests: [{ id: 'r1', name: 'Paul_H', rp: 88, league: 'bronze' }], asked: [{ id: 'a1', name: 'NightOwl', rp: 903, league: 'gold' }] }),
  'lobby-friends-party': (ctx) => friendsView(ctx, { friends: inParty, party: PARTY }),
  'lobby-friends-empty': (ctx) => friendsView(ctx, {}),
  'lobby-friends-guest': (ctx) => lobbyAt(ctx, '[data-qa="friends-open"]', { social: { account: GUEST } }),
  'lobby-friends-loading': (ctx) => friendsView(ctx, {}, { silent: true }),
  'lobby-friend-window': async (ctx) => { const page = await friendsView(ctx, { friends: FRIENDS }); await press(page, '[data-qa="friend-row"] .player-name'); await settle(page, 600); return page; },
  'lobby-friend-watch': async (ctx) => {
    const page = await friendsView(ctx, { friends: FRIENDS }, { profile: () => ({ name: 'riverqueen', relation: 'friend' }) });
    await press(page, '[data-qa="friend-row"]:has([data-qa="row-watch"]) .player-name');
    await settle(page, 600);
    return page;
  },
  'lobby-friend-hands': async (ctx) => {
    const hands = [{ id: 'a', sentence: 'Mina trifft das Full House am River', sharedMs: 0, stickers: 3 }, { id: 'b', sentence: 'Mina blufft alle raus', sharedMs: 0, stickers: 0 }];
    const page = await friendsView(ctx, { friends: FRIENDS }, { profile: () => ({ name: 'Mina', relation: 'friend', hands, rivalry: RIVALRY }) });
    await press(page, '[data-qa="friend-row"] .player-name');
    await settle(page, 600);
    return page;
  },
  'lobby-own-week': (ctx) => {
    const week = (hands, won, played, showdowns, showdownsWon, folds, goodFolds) => ({ hands, won, played, showdowns, showdownsWon, folds, goodFolds });
    const weeks = { last: week(210, 40, 46, 21, 14, 20, 14), before: week(180, 32, 62, 24, 9, 18, 12) };
    return lobbyAt(ctx, '[data-qa="today-week"]', { account: SIGNED_IN, challenges: { ...CHALLENGES, weeks }, social: { state: NOBODY, profile: () => ({ name: 'Layouttest', weeks }) } }, 600);
  },

  // ---- Account ----
  'lobby-account': (ctx) => account(ctx, { account: GUEST }),
  'lobby-account-signed-in': (ctx) => account(ctx, { account: SIGNED_IN }),
  'lobby-account-delete': async (ctx) => { const page = await account(ctx, { account: SIGNED_IN }); await press(page, '[data-qa="delete"]'); await settle(page, 400); return page; },
  /** The browser allows notifications: the switches are there, and two are on. */
  'lobby-account-push': (ctx) => account(ctx, {
    account: SIGNED_IN,
    seed: () => {
      Object.defineProperty(Notification, 'permission', { get: () => 'granted' });
      localStorage.setItem('pokerclub:push', JSON.stringify({ wants: { invites: true, evenings: true, hands: false }, as: 'qa' }));
    },
  }),
  'lobby-account-off': (ctx) => account(ctx, { routes: { '**/api/account/me': (r) => r.abort() } }),

  // ---- Atelier ----
  'lobby-shop': (ctx) => atelier(ctx),
  'lobby-shop-end': async (ctx) => { const page = await atelier(ctx); await scrollToEnd(page); await settle(page, 700); return page; },
  'lobby-tryon': async (ctx) => { const page = await atelier(ctx, {}, 700); await press(page, '[data-qa^="set-open-"]'); await settle(page, 1300); return page; },
  'lobby-rims': async (ctx) => {
    const page = await atelier(ctx, { account: SIGNED_IN, challenges: { ...CHALLENGES, keepsakes: ['rim_bronze', 'rim_silber'] } }, 0);
    await page.locator('[data-qa="equip-rim-default"]').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await settle(page, 1100);
    return page;
  },
  'lobby-rim-tryon': async (ctx) => { const page = await LOBBY['lobby-rims'](ctx); await press(page, '[data-qa="equip-rim-rim_diamant"]'); await settle(page, 900); return page; },
};

/** Other scenes show the same people. */
export const PEOPLE = { RIVALRY, INVITED, NEWCOMER: { ...CAREER, hands: 34, won: 11, played: 24, showdowns: 6, showdownsWon: 3, folds: 7, goodFolds: 7 } };
