/** Around the table: the way in, waiting, watching, menus, windows, and what goes wrong. */
import { BASE, raiseThenFold, settle } from '../harness.mjs';
import { FRIENDS, NOBODY } from '../social-mock.mjs';
import { change, holdMoment, isPortrait, never, openMenu, openTable, press, ROOM, scrollToEnd, table } from './kit.mjs';
import { GUEST, PEOPLE } from './lobby.mjs';

const SOCKET = /\/parties\/main\//;
/** The page of a table whose connection does what `answers` says; no table behind it. */
async function noTable(ctx, answers, prepare) {
  const page = await ctx.open();
  if (prepare) await prepare(page);
  await page.routeWebSocket(SOCKET, answers);
  await page.goto(`${BASE}/room/${ROOM}`);
  return page;
}
const refuse = (ws, code, message) => ws.send(JSON.stringify({ type: 'error', code, message }));

/** Somebody has opened the page of the table, and `friends` sit there already; the hero sits down first or last. */
async function waiting(ctx, { friends = 3, heroFirst }) {
  const { page, room } = await openTable(ctx);
  if (heroFirst) await room.seatHero(0);
  await room.fill(0, friends);
  if (!heroFirst) await room.seatHero(0);
  await settle(page, 1200);
  return page;
}

/** The window of an opponent; `n`: which stool, counted from the first that is not the own one. */
const playerAt = async (ctx, n, social = {}) => {
  const { page } = await table(ctx, { social: { profile: () => ({ here: { hands: 34, won: 8 } }), ...social } });
  const stool = page.locator('[data-qa="seat"]:not(.is-hero)').nth(n);
  if (await isPortrait(page)) await stool.tap(); else await stool.click();
  await settle(page, 700);
  return page;
};

/** A ranked round: what the server counts for everybody, and what `more(seat)` changes. */
async function ranked(ctx, more = () => ({}), patch = {}) {
  const { page, room } = await table(ctx);
  const counted = {
    sessionBuyInTotal: 1000, sessionBestNetChips: 0, activeHandsPlayed: 6, requiredActiveHands: 18, commitmentFulfilled: false, rpRates: { win: 1, loss: 0.2 }, escrowRp: 7,
    consecutiveTimeoutHands: 0, isAfk: false, canVoteKick: false, kickVotes: [], kickVotesNeeded: 3, afkGraceDeadlineAt: null,
  };
  await change(room, page, (st) => ({
    ...st, ...patch, config: { ...st.config, mode: 'competitive', competitiveTierId: 'basalt' },
    seats: st.seats.map((s, i) => s && { ...s, competitive: { ...counted, ...more(i, room.clock) } }),
  }));
  return page;
}
const isPublic = (st) => ({ ...st, config: { ...st.config, visibility: 'public' } });
/** The own stack is gone, and the others play on without this seat. */
const withoutChips = (more = {}) => (st) => {
  const at = Math.max(0, st.seats.findIndex((s) => s?.holeCards));
  const me = { ...st.seats[at], stack: 0, hasCards: false, holeCards: null, status: 'sitting_out', ...more };
  return { ...st, activeSeatIndex: 1, seats: st.seats.with(at, me) };
};
const askedToRebuy = (st) => {
  const next = withoutChips({ isHost: false })(st);
  const me = next.seats.find((s) => s?.stack === 0);
  return { ...next, pendingRebuys: [{ playerId: me.playerId, name: me.name, amount: 1000 }] };
};
const rebuy = async (ctx, patch) => {
  const { page, room } = await table(ctx);
  await change(room, page, patch);
  return page;
};

export const AROUND = {
  // ---- The way in ----
  'table-loading': async (ctx) => { const page = await noTable(ctx, never); await settle(page, 900); return page; },
  /** Six seconds without an answer. */
  'table-silent': async (ctx) => {
    const page = await noTable(ctx, never, (p) => p.clock.install());
    await page.waitForSelector('[data-qa="table-gate"]');
    await settle(page, 300);
    await page.clock.fastForward(7000);
    await settle(page, 400);
    return page;
  },
  'table-gone': async (ctx) => { const page = await noTable(ctx, (ws) => ws.close({ code: 1013, reason: 'room full' })); await settle(page, 1600); return page; },
  'table-password': async (ctx) => { const page = await noTable(ctx, (ws) => { refuse(ws, 'PASSWORD_REQUIRED', 'Passwort nötig.'); ws.onMessage(never); }); await settle(page, 1200); return page; },
  'table-password-wrong': async (ctx) => {
    const page = await noTable(ctx, (ws) => {
      const typed = new URL(ws.url()).searchParams.get('pw');
      setTimeout(() => refuse(ws, typed ? 'WRONG_PASSWORD' : 'PASSWORD_REQUIRED', 'Passwort'), 150);
    });
    const field = page.locator('input[type="password"]');
    await field.fill('sommer');
    await field.press('Enter');
    await page.getByRole('alert').filter({ hasText: 'stimmt nicht' }).waitFor();
    await settle(page, 400);
    return page;
  },
  /** Drawing the table fails; what the browser says about it belongs to the scene. */
  'table-crashed': async (ctx) => {
    const { page, room } = await openTable(ctx);
    await change(room, page, (st) => ({ ...st, seats: 'broken' }));
    await page.waitForSelector('[data-qa="error-gate"]');
    page.errors.length = 0;
    return page;
  },
  'table-join': async (ctx) => {
    const { page } = await table(ctx, { hero: false, fill: 2, start: false });
    await press(page, (await isPortrait(page)) ? '[data-qa="quick-seat"]' : '[data-qa="empty-seat"]');
    await settle(page, 600);
    return page;
  },
  /** The remembered name already sits at the table. */
  'table-name-taken': async (ctx) => {
    const { page, room } = await openTable(ctx, {}, { seed: () => localStorage.setItem('pokerclub:name', 'Mara') });
    await room.fill(0, 2);
    await settle(page, 700);
    if (await isPortrait(page)) await press(page, '[data-qa="quick-seat"]');
    else {
      await press(page, '[data-qa="empty-seat"]');
      await page.locator('.hud-modal button[type="submit"]').click();
    }
    await page.waitForSelector('.hud-modal [role="alert"]');
    await settle(page, 500);
    return page;
  },
  'table-seats-taken': async (ctx) => {
    const { page, room } = await openTable(ctx);
    await room.fill(-1, 6);
    await room.start();
    await settle(page, 1700);
    return page;
  },

  // ---- Before the first hand ----
  'table-waiting': (ctx) => table(ctx, { fill: 0, start: false }).then((t) => t.page),
  'table-host-start': (ctx) => waiting(ctx, { heroFirst: true }),
  'table-guest-waits': (ctx) => waiting(ctx, { heroFirst: false }),
  'table-qr': async (ctx) => {
    const { page } = await table(ctx, { fill: 0, start: false });
    await press(page, '[data-qa="waiting-qr"]');
    await page.waitForSelector('[data-qa="qr-code"]');
    await settle(page, 500);
    return page;
  },
  'table-invite': async (ctx) => {
    const { page } = await table(ctx, { fill: 3, social: { state: { ...NOBODY, friends: FRIENDS } } });
    await press(page, '[data-qa="invite"]');
    await settle(page, 500);
    return page;
  },

  // ---- Watching, and an empty stack ----
  'table-watch': async (ctx) => { const { page, room } = await table(ctx, { hero: false, policy: null }); await change(room, page, isPublic); return page; },
  'table-ranked-watch': (ctx) => table(ctx, { hero: false, policy: null, room: { patch: (s) => { Object.assign(s.config, { mode: 'competitive', competitiveTierId: 'basalt' }); return s; } } }).then((t) => t.page),
  'table-rebuy-host': (ctx) => rebuy(ctx, withoutChips({ isHost: true })),
  'table-rebuy-guest': (ctx) => rebuy(ctx, withoutChips({ isHost: false })),
  'table-rebuy-asked': (ctx) => rebuy(ctx, askedToRebuy),
  'table-rebuy-public': (ctx) => rebuy(ctx, (st) => isPublic(withoutChips()(st))),

  // ---- A ranked round ----
  'table-ranked': (ctx) => ranked(ctx),
  'table-ranked-leave': async (ctx) => {
    const page = await ranked(ctx);
    await openMenu(page);
    await press(page, '[data-qa="competitive-exit-open"]');
    await page.waitForSelector('[data-qa="competitive-exit"]');
    await settle(page, 500);
    return page;
  },
  /** The others want to give the own seat away: fourteen seconds to answer. */
  'table-ranked-presence': (ctx) => ranked(ctx, (i, now) => (i === 0 ? { isAfk: true, afkGraceDeadlineAt: now + 14_000, pendingAfkKick: true } : {}), { activeSeatIndex: 1 }),
  'table-ranked-absent': async (ctx) => {
    const page = await ranked(ctx, (i) => (i === 3 ? { isAfk: true, canVoteKick: true, kickVotes: ['somebody'] } : {}));
    await page.locator('[data-qa="seat"]').filter({ hasText: 'Aiko' }).first().click({ force: true });
    await page.waitForSelector('[data-qa="afk-popover"]');
    await settle(page, 500);
    return page;
  },

  // ---- Menus and what they ask ----
  'table-menu': async (ctx) => { const { page } = await table(ctx); await openMenu(page); return page; },
  'table-menu-end': async (ctx) => { const page = await AROUND['table-menu'](ctx); await scrollToEnd(page); return page; },
  'table-leave': async (ctx) => { const page = await AROUND['table-menu'](ctx); await press(page, '[data-qa="exit-lobby"]'); await page.waitForSelector('[data-qa="exit-confirm"]'); await settle(page, 500); return page; },
  'table-host': async (ctx) => {
    const { page, room } = await table(ctx, { hero: false, fill: 0, start: false });
    await room.seatHero(0);
    await room.fill(0, 5);
    await room.start();
    await room.runTo(0, raiseThenFold(25));
    await settle(page, 1200);
    const corner = '[aria-label="Host-Steuerung öffnen"]';
    if (await page.locator(corner).isVisible().catch(() => false)) await press(page, corner);
    else { await openMenu(page); await press(page, '[data-qa="mobile-host"]'); }
    await settle(page, 800);
    return page;
  },
  'table-host-remove': async (ctx) => { const page = await AROUND['table-host'](ctx); await press(page, '[data-qa="kick"]'); await page.waitForSelector('[data-qa="kick-confirm"]'); await settle(page, 400); return page; },

  // ---- People and stickers ----
  'table-player': (ctx) => playerAt(ctx, 2),
  'table-player-side': (ctx) => playerAt(ctx, 0),
  'table-player-friend': (ctx) => playerAt(ctx, 4, { profile: () => ({ name: 'Luzie', relation: 'friend', rivalry: PEOPLE.RIVALRY }), state: { ...NOBODY, friends: [{ ...FRIENDS[4], name: 'Luzie' }] } }),
  'table-player-new': (ctx) => playerAt(ctx, 2, { profile: () => ({ career: PEOPLE.NEWCOMER, here: { hands: 7, won: 2 } }) }),
  'table-player-guest': (ctx) => playerAt(ctx, 2, { account: GUEST, profile: () => ({ kind: 'guest', career: null, rp: null, league: null, here: { hands: 12, won: 2 } }) }),
  'table-stickers': async (ctx) => { const { page } = await table(ctx); await press(page, '[data-qa="sticker-trigger"], [data-qa="seat"].is-hero'); await settle(page, 900); return page; },
  'table-sticker-air': async (ctx) => { const { page, room } = await table(ctx); await room.npcSay(3, 'laugh'); await settle(page, 700); await holdMoment(page); return page; },
  /** A throw is earned: whom shall it hit? */
  'table-throw': async (ctx) => {
    const { page, room } = await table(ctx);
    room.pageConns.get(room.pageConnId).send(JSON.stringify({ type: 'table:tomatoCharge', charge: { handId: room.state().handId, remainingMs: 15_000 } }));
    await page.waitForSelector('[data-qa="tomato-button"]');
    await settle(page, 700);
    return page;
  },
  'table-notice': (ctx) => table(ctx, { social: { state: PEOPLE.INVITED } }).then((t) => t.page),
  /** The table turns something down. */
  'table-refused': async (ctx) => {
    const { page, room } = await table(ctx);
    refuse(room.pageConns.get(room.pageConnId), 'NOT_YOUR_TURN', 'Du bist nicht am Zug.');
    await settle(page, 600);
    return page;
  },
};
