/** The hand that runs: who is on the clock, how much time is left, the action bar and what lies on the cloth. */
import { defaultPolicy, raiseThenFold, riggedDeck, settle } from '../harness.mjs';
import { change, isPortrait, openTable, press, table } from './kit.mjs';

const LONG = ['Maximilian-Alexan', 'Dr. Friederike W.', 'xX_RiverRat_Xx99', 'Jo', 'Wolfgang Amadeus', 'Li', 'Bartholomäus K.', 'Ann-Kathrin'].map((n) => n.slice(0, 16));
const EXTREME = { names: LONG, heroName: 'Konstantin-Emil', stack: 1250000, sb: 5000, bb: 10000 };
/** Seconds left of 60: in the middle of a turn, and just before it runs out. */
const MIDDLE = 36;
const LAST = 4;

const FOLDS_FIRST = [1, 4, 6, 8];
const FLOP_ACTOR = 5;
/**
 * On the flop: a pot in the middle, a bet and a call in front of it, and seat 5 thinks. Seats 1, 4, 6 and 8 have folded,
 * the own seat still waits. `seconds`: what is left of the turn.
 */
export async function opponentThinks(ctx, { seconds = MIDDLE, raise = 25, bet = 40, ...options } = {}) {
  const { page, room } = await table(ctx, { ...options, policy: null });
  await room.play((st, seat) => {
    const owes = st.currentHighBet > seat.currentBet;
    if (st.street !== 'preflop') return owes ? ['call'] : ['bet', bet];
    if (FOLDS_FIRST.includes(seat.seatIndex)) return ['fold'];
    return st.currentHighBet <= st.config.bigBlind ? ['raise', raise] : defaultPolicy(st, seat);
  }, (st) => st.street === 'flop' && st.activeSeatIndex === FLOP_ACTOR);
  room.holdTurnClock(seconds);
  await settle(page, 1700);
  return { page, room };
}
/** The own turn, facing a raise, with `seconds` left. */
async function heroThinks(ctx, seconds, options) {
  const { page, room } = await table(ctx, options);
  room.holdTurnClock(seconds);
  await settle(page, 700);
  return { page, room };
}

/** The connection is gone and does not come back. */
async function cutLine({ page, room }) {
  await page.routeWebSocket(/\/parties\/main\//, (ws) => ws.close({ code: 1006 }));
  room.pageConns.get(room.pageConnId).close({ code: 1012 });
  await settle(page, 2600);
  return page;
}

/** Another look of the table, chosen by its host. */
const onSkin = (tableSkinId) => (room) => { room.patch = (st) => ({ ...st, config: { ...st.config, tableSkinId } }); };

/** Every league rim around one table, one with a frame and one with a badge on top. */
const SEVEN_RIMS = { seats: 7, before: (room) => {
  const { seats } = room.table.debugServerState();
  ['rim_silber', 'rim_bronze', 'rim_gold', 'rim_platin', 'rim_diamant', 'rim_meister'].forEach((rim, i) => { seats[i].rim = rim; });
  seats[2].frame = 'frame_vermilion';
  seats[4].badge = 'badge_royal_flush';
} };

/** Everything a stool can wear at once, on the green table, with bets of nine chip sets and names of full length. */
const DRESSED = { seats: 9, room: EXTREME, before: (room) => {
  const wear = {
    rim: ['rim_silber', 'rim_bronze', 'rim_gold', 'rim_platin', 'rim_diamant', 'rim_meister'], frame: ['frame_bamboo', 'frame_vermilion', 'frame_indigo_ink', 'frame_copper'],
    chips: [undefined, 'chips_copper_ivory', 'chips_pearl', 'chips_snow', 'chips_sumi_lacquer'], badge: ['badge_royal_flush', undefined, 'badge_tea_master', undefined, 'badge_origami'],
    title: [undefined, 'title_night_owl', undefined, 'title_quiet_shark'],
  };
  room.table.debugServerState().seats.forEach((s, i) => { for (const [slot, looks] of Object.entries(wear)) { const look = looks[i % looks.length]; if (look) s[slot] = look; } });
  onSkin('table_heritage_green')(room);
} };

/** Different stacks, everybody all-in: a main pot and a side pot for everybody else. */
const allIn = (seats) => ({
  seats,
  room: {
    ...EXTREME,
    decks: [riggedDeck([...[['AC', 'KD'], ['8H', '8C'], ['KS', 'TD'], ['5C', '6C'], ['AH', '3H'], ['QS', 'JD'], ['9S', 'TS'], ['4H', '4S']].slice(0, seats - 1), ['7D', '7S']], ['7H', '9C', '4D', '2S', '7C'])],
    timings: { showdownHoldMs: 60000, showWindowMs: 60000 },
  },
  before: (room) => {
    room.table.debugServerState().seats.forEach((s, i) => { s.stack = [1250000, 90000, 1140000, 310000, 640000, 55000, 1250000, 480000, 820000][i]; });
  },
  policy: null,
});

/** The own turn with the choice of the amount open: always there on a wide window, one tap away on a phone. */
async function choosesAmount(ctx) {
  const { page } = await table(ctx);
  if (await page.locator('[data-qa="col-more"]').isVisible().catch(() => false)) await press(page, '[data-qa="col-more"]');
  else if (await isPortrait(page)) await press(page, '[data-qa="action-dock"] button:last-child');
  await settle(page, 700);
  return page;
}

/** An opponent is on the clock before the flop, the own seat has not acted yet. */
async function beforeOwnTurn(ctx) {
  const { page, room } = await table(ctx, { policy: null });
  await room.runTo(4, raiseThenFold(25));
  await settle(page, 900);
  return page;
}

/** A tournament of six; `out`: the seats that are out, in the order they left. The last one left has won. */
async function tournament(ctx, out, patch = {}) {
  const over = out.length === 5;
  const { page, room } = await table(ctx, { start: !over });
  await change(room, page, (st) => {
    const places = out.map((i, k) => ({ i, place: 6 - k }));
    if (over) places.push({ i: st.seats.findIndex((_, i) => !out.includes(i)), place: 1 });
    const seats = st.seats.map((s, i) => {
      const { place } = places.find((p) => p.i === i) ?? {};
      if (!place) return s;
      return { ...s, place, hasCards: false, holeCards: null, currentBet: 0, stack: place === 1 ? 6000 : 0, status: place === 1 ? 'active' : 'sitting_out' };
    });
    return {
      ...st, ...patch, seats, config: { ...st.config, tournament: { levelMin: 5 } }, ...(over ? { evening: { hands: 38, startedAt: room.clock - 2_400_000, endedAt: room.clock } } : {}),
      tournament: { level: 1, nextLevelAt: over ? null : room.clock + 143_000, field: 6, places: places.map(({ i, place }) => ({ playerId: seats[i].playerId, name: seats[i].name, place })).toReversed(), over },
    };
  });
  return page;
}

/** The three-card rule, with the button at the hero: `cards` answers the question, `answers` are the seats that have laid one down. */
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
const pageOf = (scene) => scene.then((t) => t.page);

export const TABLE = {
  // ---- The own turn ----
  'table-2': (ctx) => pageOf(table(ctx, { seats: 2 })),
  'table-6': (ctx) => pageOf(table(ctx)),
  'table-9': (ctx) => pageOf(table(ctx, { seats: 9 })),
  'table-extreme': (ctx) => pageOf(table(ctx, { seats: 9, room: EXTREME, policy: raiseThenFold(1000000) })),
  'table-dressed': (ctx) => pageOf(table(ctx, { ...DRESSED, policy: raiseThenFold(1000000) })),
  /** Everybody called on the flop and checked since: the whole board, a big pot, and nothing to pay. */
  'table-river': async (ctx) => {
    const { page, room } = await table(ctx, { policy: null });
    await room.play((st, seat) => {
      if (st.street === 'preflop' && FOLDS_FIRST.includes(seat.seatIndex)) return ['fold'];
      return st.street === 'flop' && st.currentHighBet === 0 ? ['bet', 40] : defaultPolicy(st, seat);
    }, (st) => st.street === 'river' && st.activeSeatIndex === 0);
    room.holdTurnClock(MIDDLE);
    await settle(page, 2600);
    return page;
  },
  'table-urgent': (ctx) => pageOf(heroThinks(ctx, LAST)),
  /** The last ten seconds begin: half a minute more is on offer. */
  'table-more-time': async (ctx) => {
    const { page } = await heroThinks(ctx, 9);
    await page.waitForSelector('[data-qa="more-time"]');
    return page;
  },
  'table-lost-turn': async (ctx) => cutLine(await heroThinks(ctx, MIDDLE)),

  // ---- Somebody else's turn ----
  'table-opponent-turn': (ctx) => pageOf(opponentThinks(ctx)),
  'table-opponent-urgent': (ctx) => pageOf(opponentThinks(ctx, { seconds: LAST })),
  'table-9-turn': (ctx) => pageOf(opponentThinks(ctx, { seats: 9 })),
  'table-extreme-turn': (ctx) => pageOf(opponentThinks(ctx, { seats: 9, room: EXTREME, raise: 150000, bet: 400000 })),
  'table-green': (ctx) => pageOf(opponentThinks(ctx, { before: onSkin('table_heritage_green') })),
  'table-bordeaux': (ctx) => pageOf(opponentThinks(ctx, { before: onSkin('table_heritage_bordeaux') })),
  'table-rims': (ctx) => pageOf(table(ctx, { ...SEVEN_RIMS, policy: null })),
  'table-rims-turn': (ctx) => pageOf(opponentThinks(ctx, SEVEN_RIMS)),
  'table-lost': async (ctx) => cutLine(await opponentThinks(ctx)),
  'table-preaction': beforeOwnTurn,
  'table-preaction-set': async (ctx) => {
    const page = await beforeOwnTurn(ctx);
    await press(page, '[data-pre="checkfold"]');
    await settle(page, 400);
    return page;
  },

  // ---- The amount ----
  'table-raise': choosesAmount,
  'table-raise-allin': async (ctx) => {
    const page = await choosesAmount(ctx);
    await press(page, '[data-preset="allin"]');
    await settle(page, 500);
    return page;
  },

  // ---- Everything in the middle ----
  /** On the way: eight bets of different size lie there, and the last one still has to act. */
  'table-allin-9': async (ctx) => {
    const { page, room } = await table(ctx, allIn(9));
    await room.shoveAll((st) => st.seats.filter((s) => s.stack > 0).length === 1);
    await settle(page, 1500);
    await ctx.picture(page, 'table-allin-9-bets');
    await room.shoveAll();
    await page.waitForSelector('[data-qa="winner"], [data-qa="winner-line"]', { state: 'attached', timeout: 20000 });
    await settle(page, 2600);
    return page;
  },
  'table-allin-6': async (ctx) => {
    const { page, room } = await table(ctx, allIn(6));
    await room.shoveAll();
    await page.waitForSelector('[data-qa="winner"], [data-qa="winner-line"]', { state: 'attached', timeout: 20000 });
    await settle(page, 2600);
    return page;
  },
  /** Two are all-in and may lay the board out twice. */
  'table-twice': async (ctx) => {
    const { page, room } = await table(ctx, { policy: null, room: { twice: true, timings: { runTwiceMs: 60_000 } } });
    await room.play((st, seat) => {
      if (seat.seatIndex === 3) return ['allin'];
      return seat.seatIndex === 0 ? ['call'] : ['fold'];
    });
    await page.waitForSelector('[data-qa="twice-choice"]');
    await settle(page, 1700);
    return page;
  },

  // ---- Breaks and tournaments ----
  'table-pause': async (ctx) => {
    const { page, room } = await table(ctx);
    await room.table.handleMessage('npc-1', { type: 'admin:pause', paused: true });
    await settle(page, 900);
    return page;
  },
  ...Object.fromEntries([['table-halted', 'storage_error'], ['table-halted-full', 'outbox_full']].map(([name, settlementError]) => [name, async (ctx) => {
    const { page, room } = await table(ctx);
    await change(room, page, (st) => ({ ...st, isPaused: true, settlementError, activeSeatIndex: null, turnDeadlineTs: null, nextHandAt: null, board: ['AS', 'KD', '9C', '4H', '2S'] }));
    return page;
  }])),
  /** One of six is out, and the blinds rise in a moment. */
  'table-tournament': (ctx) => tournament(ctx, [5]),
  'table-tournament-out': (ctx) => tournament(ctx, [5, 0], { activeSeatIndex: 1 }),
  'table-tournament-over': (ctx) => tournament(ctx, [5, 0, 4, 1, 2]),

  // ---- The three-card rule ----
  'three-choice': (ctx) => pageOf(threeCardTable(ctx)),
  'three-choice-other': async (ctx) => {
    const { room, page } = await threeCardTable(ctx);
    await change(room, page, (st) => ({ ...st, dealerSeatIndex: 2, dealChoice: st.dealChoice && { ...st.dealChoice, seatIndex: 2, playerId: st.seats[2].playerId } }));
    return page;
  },
  'three-cards': (ctx) => pageOf(threeCardTable(ctx, { cards: 3, answers: [2, 4] })),
  'three-cards-full': (ctx) => pageOf(threeCardTable(ctx, { seats: 9, cards: 3 })),
  'three-cards-laid': async (ctx) => {
    const { page } = await threeCardTable(ctx, { cards: 3, answers: [1, 2] });
    await press(page, '[data-qa="lay-down"] >> nth=1');
    await settle(page, 1300);
    return page;
  },

  /** The first explanation of Floppy, before the first decision of a new player. */
  'table-floppy': async (ctx) => {
    const { page, room } = await openTable(ctx, {
      decks: [riggedDeck([['KS', 'QC'], ['8H', '8C'], ['JS', 'TC'], ['5C', '6C'], ['4S', '3S'], ['7D', '7S']], ['KH', '7C', '4D', '2S', 'JC'])],
    }, { floppy: 'explains', seed: () => localStorage.setItem('pokerclub:croupier', JSON.stringify({ hands: 0, understood: false, seen: [], on: true })) });
    await room.fill(0, 5);
    await room.seatHero(0, 'Pia');
    await room.start();
    await page.waitForSelector('.croupier-note', { timeout: 15000 });
    await settle(page, 1500);
    return page;
  },
};
