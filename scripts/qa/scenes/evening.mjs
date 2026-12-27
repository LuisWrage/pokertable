/** Around an evening: its invitation, the look back, and a hand that somebody shared. Beside them the privacy page. */
import { BASE, SHARED_ID, settle } from '../harness.mjs';
import { AT_EDGE, change, noServer, NOW, openMenu, press, table } from './kit.mjs';
import { bigWin } from './results.mjs';

const HOUR = 3_600_000;
const PLANNED = {
  id: 'ABCDEFGH2345', code: 'CLUB-QA234', startMs: new Date(2026, 11, 29, 20).getTime(), host: 'Mina', seats: 6, sb: 5, bb: 10, stack: 1000,
  coming: ['Mina', 'Kenji'], notComing: ['Tobi'], cancelled: false, mine: false, answer: null,
};

/** The page of a planned evening, opened by Pia. */
async function evening(ctx, more, name = 'Pia') {
  const page = await ctx.open();
  await page.clock.setFixedTime(NOW);
  await noServer(page);
  await page.route('**/api/evenings/**', (r) => r.fulfill({ json: { ...PLANNED, ...more } }));
  if (name) await page.addInitScript((called) => localStorage.setItem('pokerclub:name', called), name);
  await page.goto(`${BASE}/abend/${PLANNED.id}`);
  await page.waitForSelector('[data-qa="evening-dock"]');
  await settle(page, 1200);
  return page;
}
const OWN = { mine: true, answer: true, host: 'Pia', coming: ['Pia', 'Kenji'] };

/** One played hand is enough for all scenes that look at it. */
let recorded = null;
const record = (ctx) => (recorded ??= bigWin(ctx, { heroName: 'Luis' }).then(async ({ page, room }) => {
  await press(page, '[data-qa="share-hand"]', AT_EDGE);
  const sentence = await page.locator('[data-qa="share-sentence"]').textContent();
  await room.table.handleMessage(room.pageConnId, { type: 'hand:share', handId: room.state().handId, own: true });
  return { id: SHARED_ID, sentence, replay: room.shared, stickers: [{ id: 'laugh', count: 3 }, { id: 'cool', count: 1 }], mySticker: null, mine: false };
}));
/** A friend opens the link of a shared hand. */
async function sharedHand(ctx) {
  const hand = await record(ctx);
  const page = await ctx.open();
  await noServer(page);
  await page.route('**/api/hands/**', (r) => r.fulfill({ json: hand }));
  await page.goto(`${BASE}/hand/${SHARED_ID}`);
  await page.waitForSelector('[data-qa="replay-dock"]');
  await settle(page, 700);
  return page;
}
/** The hand waits at its biggest decision. */
async function question(ctx) {
  const page = await sharedHand(ctx);
  await press(page, '[data-qa="replay-river"]');
  await page.waitForSelector('[data-qa="replay-question"]', { timeout: 15000 });
  await settle(page, 900);
  return page;
}

export const EVENING = {
  'evening-invited': (ctx) => evening(ctx, {}),
  'evening-invited-new': (ctx) => evening(ctx, {}, null),
  'evening-coming': (ctx) => evening(ctx, { answer: true, coming: ['Mina', 'Kenji', 'Pia'] }),
  'evening-own': (ctx) => evening(ctx, OWN),
  'evening-move': async (ctx) => { const page = await evening(ctx, OWN); await press(page, '[data-qa="evening-move"]'); await settle(page, 500); return page; },
  'evening-call-off': async (ctx) => { const page = await evening(ctx, OWN); await press(page, '[data-qa="evening-call-off"]'); await settle(page, 500); return page; },
  'evening-cancelled': (ctx) => evening(ctx, { cancelled: true }),
  /** Somebody got up and opened the next table while the hand still runs, and it is the own turn. */
  'evening-next': async (ctx) => {
    const { room, page } = await table(ctx);
    await change(room, page, (st) => ({ ...st, evening: { hands: 84, startedAt: room.clock - 2 * HOUR, endedAt: room.clock, best: null, bluff: null, next: { code: 'CLUB-QA567', name: 'Benedikt' } } }));
    await page.waitForSelector('[data-qa="evening-notice"]');
    return page;
  },
  /** The look back when leaving: a full table, the best hand, a bluff, winners and losers. */
  'evening-recap': async (ctx) => {
    const { page } = await table(ctx, { before: (r) => {
      [...r.table.table.players.values()].forEach((meta, i) => { meta.totalBuyIn -= [1240, 310, 0, -420, -1130, 0][i] ?? 0; });
      r.table.debugServerState().evening = {
        hands: 84, startedAt: r.clock - 2.2 * HOUR, endedAt: r.clock,
        best: { name: 'Mara', chips: 1200, hand: 'Flush', cards: ['AD', 'KD', '9D', '6D', '2D'] },
        bluff: { name: 'Benedikt', chips: 340, cards: ['7C', '2D'] },
      };
    } });
    await openMenu(page);
    await press(page, '[data-qa="exit-lobby"]');
    await press(page, '[data-qa="exit-confirm"]');
    await page.waitForSelector('[data-qa="evening"]', { timeout: 8000 });
    await settle(page, 700);
    return page;
  },

  /** Stopped on the turn. */
  'hand-replay': async (ctx) => {
    const page = await sharedHand(ctx);
    await press(page, '[data-qa="replay-turn"]');
    await press(page, '[data-qa="replay-toggle"]');
    await settle(page, 1200);
    return page;
  },
  'hand-question': question,
  'hand-answered': async (ctx) => { const page = await question(ctx); await press(page, '[data-qa^="choice-"]'); await settle(page, 300); return page; },
  'hand-end': async (ctx) => {
    const page = await sharedHand(ctx);
    await press(page, '[data-qa="replay-end"]');
    await page.waitForSelector('[data-qa="winner-line"]', { timeout: 15000 });
    await settle(page, 2500);
    return page;
  },
  'hand-gone': async (ctx) => {
    const page = await ctx.open();
    await noServer(page);
    await page.route('**/api/hands/**', (r) => r.fulfill({ status: 410, json: { error: 'GONE' } }));
    await page.goto(`${BASE}/hand/${SHARED_ID}`);
    await settle(page, 900);
    return page;
  },

  privacy: async (ctx) => { const page = await ctx.open(); await page.goto(`${BASE}/datenschutz.html`); await settle(page, 300); return page; },
};
