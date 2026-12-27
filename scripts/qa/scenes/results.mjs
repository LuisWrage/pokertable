/** The end of a hand: who wins, what the table says about it, and what can be done with the hand afterwards. */
import { defaultPolicy, riggedDeck, settle } from '../harness.mjs';
import { AT_EDGE, holdMoment, openMenu, press, RESULT_STAYS, table } from './kit.mjs';

/** Dealt from seat 1 on, the own seat last. */
const OTHERS = [['KS', 'QC'], ['8H', '8C'], ['JS', 'TC'], ['5C', '6C'], ['4S', '3S']];
const FLUSH = riggedDeck([...OTHERS, ['AD', '9D']], ['KD', '6D', '2D', 'TS', '4H']);
const FLUSH_MISSED = riggedDeck([['KS', 'KC'], ...OTHERS.slice(1), ['AD', '9D']], ['KD', '6D', '4H', 'TS', '2C']);
const SEAT_3_STRAIGHT_FLUSH = riggedDeck([['3D', '3C'], ['KS', '7D'], ['JH', 'TH'], ['5C', '6C'], ['AD', 'JS'], ['KD', 'QC']], ['9H', '8H', '7H', 'TS', 'TC']);

/** Seats 1 and 2 stay in with the hero, everybody else folds before the flop. */
const threeStay = (st, seat) => (st.street === 'preflop' && seat.seatIndex > 2 && seat.currentBet < st.currentHighBet ? ['fold'] : defaultPolicy(st, seat));

/** A hand with these cards is played to its end, and the winner is marked. */
async function played(ctx, deck, policy, more) {
  const { page, room } = await table(ctx, { room: { decks: [deck], timings: RESULT_STAYS, ...more }, policy: null });
  await room.play(policy);
  await page.waitForSelector('[data-qa="winner"], [data-qa="winner-line"]', { state: 'attached', timeout: 20000 });
  return { page, room };
}
/** The hero takes the pot with a flush; `bets`: what he bets on the streets after the flop has come. */
const ownWin = (ctx, bets = { river: 40 }, more = {}) => played(ctx, FLUSH, (st, seat) => (seat.seatIndex === 0 && bets[st.street] && !st.currentHighBet ? ['bet', bets[st.street]] : threeStay(st, seat)), more);
/** The same with a pot worth talking about: the table offers to share it. */
export async function bigWin(ctx, more) {
  const { page, room } = await ownWin(ctx, { flop: 40, turn: 110, river: 300 }, more);
  await page.waitForSelector('[data-qa="share-hand"]', { timeout: 20000 });
  await settle(page, 1600);
  return { page, room };
}
/** The hero pays for a flush draw on the flop and misses. */
async function lostCall(ctx) {
  const { page } = await played(ctx, FLUSH_MISSED, (st, seat) => {
    if (st.street === 'preflop' && seat.seatIndex > 1 && seat.currentBet < st.currentHighBet) return ['fold'];
    return st.street === 'flop' && seat.seatIndex === 1 && !st.currentHighBet ? ['bet', 60] : defaultPolicy(st, seat);
  });
  await settle(page, 1500);
  await press(page, '[data-qa="croupier-tap"]');
  await page.waitForSelector('[data-qa="croupier-call"]');
  await settle(page, 900);
  return page;
}

export const RESULTS = {
  /** The pot has just reached the winner, and what was won stands there in large. */
  'table-win': async (ctx) => {
    const { page } = await ownWin(ctx);
    await holdMoment(page, '[data-qa="hero-win-plus"], [data-qa="win-amount"]');
    return page;
  },
  'table-win-later': async (ctx) => { const { page } = await ownWin(ctx); await settle(page, 3400); return page; },
  'table-opponent-wins': async (ctx) => {
    const { page } = await played(ctx, SEAT_3_STRAIGHT_FLUSH, (st, seat) => {
      if (st.street === 'preflop' && ![0, 3].includes(seat.seatIndex)) return ['fold'];
      return seat.seatIndex === 3 && st.street === 'river' && !st.currentHighBet ? ['bet', 40] : defaultPolicy(st, seat);
    });
    await settle(page, 1500);
    return page;
  },
  'table-foldwin': async (ctx) => {
    const { page, room } = await table(ctx, { room: { timings: RESULT_STAYS }, policy: () => ['fold'] });
    if (room.state().activeSeatIndex === 0) await room.heroAct('raise', 40);
    await room.runTo(0, () => ['fold']);
    await settle(page, 2600);
    return page;
  },
  /** The win fills a stage of a challenge and brings the week forward. */
  'table-challenge': async (ctx) => {
    const { page, room } = await ownWin(ctx);
    room.pageConns.get(room.pageConnId).send(JSON.stringify({ type: 'challenge:steps', handId: room.state().handId, steps: [{ name: 'Flush', count: 3, goal: 3, rp: 5 }, { name: 'Gewinne drei Hände', count: 2, goal: 3, rp: 0 }] }));
    await settle(page, 2600);
    return page;
  },
  'table-share-offer': async (ctx) => { const { page } = await bigWin(ctx); return page; },
  'table-share': async (ctx) => {
    const { page } = await bigWin(ctx);
    await press(page, '[data-qa="share-hand"]', AT_EDGE);
    await page.waitForSelector('[data-qa="share-window"]');
    await settle(page, 600);
    return page;
  },
  /** The hands of this evening in the menu, one of them open. */
  'table-played-hands': async (ctx) => {
    const { page } = await bigWin(ctx);
    await openMenu(page);
    await press(page, '[data-qa="played-hands"] button');
    await page.locator('[data-qa="played-hands"] [data-qa="share-link"]').scrollIntoViewIfNeeded();
    await settle(page, 500);
    return page;
  },
  /** Asked after a lost call, Floppy offers to say whether it was right. */
  'table-floppy-call': lostCall,
  'table-floppy-answer': async (ctx) => { const page = await lostCall(ctx); await press(page, '[data-qa="croupier-call"]'); await settle(page, 900); return page; },
};
