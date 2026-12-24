import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PokerTable } from '../party/pokerTable';
import type { TableTimings } from '../party/table/options';
import { isBotName } from '../party/botNames';
import { canEquip, throwItemId } from '../shared/cosmetics/loadout';
import { parseClientMessage } from '../party/clientMessages';
import { buildRoomConfig, parseSetupFromJson, parseSetupFromQuery } from '../party/roomConfig';
import {
  BOT_STYLES,
  classifyMadeHand,
  classifyStartingHand,
  computeBotThinkDelayMs,
  createSeededRng,
  decideBotAction,
  detectDraws,
  legalizeBotAction,
  type BotDecisionContext,
  type BotPosition,
  type BotStreet,
  type BotStyle,
} from '../shared/engine/botBrain';
import { createShuffledDeck, evaluateRaiseLegality } from '../shared/engine/pokerEngine';
import type { CardCode, ClientMessage, PublicTableState, ServerMessage } from '../shared/types/protocol';

/* ----------------------------------------------------------------------------------------- */
/* botBrain                                                                                  */
/* ----------------------------------------------------------------------------------------- */

const ALL_CARDS: CardCode[] = (() => {
  const out: CardCode[] = [];
  for (const s of ['S', 'H', 'D', 'C']) for (const r of 'AKQJT98765432') out.push(`${r}${s}` as CardCode);
  return out;
})();

function shuffled(rng: () => number): CardCode[] {
  const d = [...ALL_CARDS];
  for (let i = d.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [d[i], d[j]] = [d[j]!, d[i]!];
  }
  return d;
}

const BOARD_LEN: Record<BotStreet, number> = { preflop: 0, flop: 3, turn: 4, river: 5 };
const POSITIONS: BotPosition[] = ['early', 'middle', 'late', 'blinds'];

/** Random but internally consistent table spot. */
function randomContext(rng: () => number, style: BotStyle, street: BotStreet, shortStack: boolean): BotDecisionContext {
  const deck = shuffled(rng);
  const bb = [2, 10, 20, 50, 100][Math.floor(rng() * 5)]!;
  const stack = shortStack ? Math.max(1, Math.floor(rng() * 14 * bb)) : Math.floor((20 + rng() * 200) * bb);
  const facing = rng() < 0.6;
  let currentHighBet = 0;
  let currentBet = 0;
  let minRaiseTo = bb;
  let raises = 0;
  if (street === 'preflop') {
    currentHighBet = bb;
    minRaiseTo = 2 * bb;
    currentBet = [0, bb / 2, bb][Math.floor(rng() * 3)]!;
    if (facing) {
      raises = 1 + Math.floor(rng() * 3);
      currentHighBet = Math.round(bb * (2 + rng() * 20 * raises));
      minRaiseTo = currentHighBet + Math.max(bb, Math.round(currentHighBet / 2));
    }
  } else if (facing) {
    raises = 1 + Math.floor(rng() * 2);
    currentHighBet = Math.round(bb * (1 + rng() * 40));
    currentBet = rng() < 0.3 ? Math.floor(currentHighBet / 3) : 0;
    minRaiseTo = currentHighBet * 2 - currentBet > currentHighBet ? currentHighBet * 2 : currentHighBet + bb;
  }
  return {
    style,
    holeCards: [deck[0]!, deck[1]!],
    board: deck.slice(2, 2 + BOARD_LEN[street]),
    street,
    pot: currentHighBet + Math.floor(rng() * 60 * bb) + bb,
    currentBet,
    currentHighBet,
    minRaiseTo,
    stack,
    bigBlind: bb,
    canRaise: rng() < 0.9,
    position: POSITIONS[Math.floor(rng() * 4)]!,
    playersInHand: 2 + Math.floor(rng() * 5),
    raisesThisStreet: raises,
    wasPreflopAggressor: rng() < 0.4,
  };
}

function expectLegal(ctx: BotDecisionContext, d: ReturnType<typeof decideBotAction>): void {
  const toCall = Math.max(0, ctx.currentHighBet - ctx.currentBet);
  const maxTotal = ctx.currentBet + ctx.stack;
  switch (d.action) {
    case 'fold':
      expect(toCall).toBeGreaterThan(0); // never fold a free check
      break;
    case 'check':
      expect(toCall).toBe(0);
      break;
    case 'call':
      expect(toCall).toBeGreaterThan(0);
      break;
    case 'bet':
    case 'raise': {
      expect(d.action === 'bet' ? ctx.currentHighBet === 0 : ctx.currentHighBet > 0).toBe(true);
      expect(ctx.canRaise).toBe(true);
      const amount = d.amount!;
      expect(Number.isSafeInteger(amount)).toBe(true);
      expect(amount).toBeGreaterThan(ctx.currentHighBet);
      expect(amount).toBeLessThanOrEqual(maxTotal);
      const allIn = amount === maxTotal;
      if (!allIn) expect(amount).toBeGreaterThanOrEqual(ctx.minRaiseTo);
      break;
    }
  }
}

describe('botBrain — starting hands, made hands, draws', () => {
  it('sorts the 169 starting hands into the five tiers', () => {
    expect(classifyStartingHand(['AS', 'AH'])).toBe('premium');
    expect(classifyStartingHand(['JS', 'JD'])).toBe('premium');
    expect(classifyStartingHand(['AS', 'KD'])).toBe('premium');
    expect(classifyStartingHand(['TS', 'TD'])).toBe('strong');
    expect(classifyStartingHand(['8S', '8D'])).toBe('strong');
    expect(classifyStartingHand(['AS', 'QD'])).toBe('strong');
    expect(classifyStartingHand(['AS', 'JS'])).toBe('strong');
    expect(classifyStartingHand(['KH', 'QH'])).toBe('strong');
    expect(classifyStartingHand(['7S', '7D'])).toBe('playable');
    expect(classifyStartingHand(['2S', '2D'])).toBe('playable');
    expect(classifyStartingHand(['7H', '6H'])).toBe('playable');
    expect(classifyStartingHand(['AH', '4H'])).toBe('playable');
    expect(classifyStartingHand(['KS', 'JD'])).toBe('playable');
    expect(classifyStartingHand(['9H', '7H'])).toBe('marginal');
    expect(classifyStartingHand(['7S', '2D'])).toBe('trash');
    expect(classifyStartingHand(['QS', '3D'])).toBe('trash');
  });

  it('reads made hands relative to the board', () => {
    expect(classifyMadeHand(['AS', 'AH'], ['KD', '7C', '2S'])).toBe('strong'); // overpair
    expect(classifyMadeHand(['KS', 'QH'], ['KD', '7C', '2S'])).toBe('strong'); // top pair good kicker
    expect(classifyMadeHand(['KS', '4H'], ['KD', '7C', '2S'])).toBe('medium'); // top pair weak kicker
    expect(classifyMadeHand(['7S', '7H'], ['KD', '7C', '2S'])).toBe('monster'); // set
    expect(classifyMadeHand(['QS', 'JH'], ['KD', '7C', '2S'])).toBe('air');
    expect(classifyMadeHand(['3S', '4H'], ['KD', 'KC', '2S', '9H', '9D'])).toBe('air'); // board two pair
  });

  it('finds flush draws, open-enders and gutshots (never on the river)', () => {
    expect(detectDraws(['AH', '5H'], ['KH', '9H', '2C']).flushDraw).toBe(true);
    expect(detectDraws(['8S', '7D'], ['6H', '5C', 'KS']).openEnded).toBe(true);
    expect(detectDraws(['9S', '7D'], ['6H', '5C', 'KS']).gutshot).toBe(true);
    expect(detectDraws(['AH', '5H'], ['KH', '9H', '2C', '3D', 'JS']).outs).toBe(0);
  });
});

describe('botBrain — legality guarantee', () => {
  const streets: BotStreet[] = ['preflop', 'flop', 'turn', 'river'];
  for (const style of BOT_STYLES) {
    for (const street of streets) {
      for (const short of [false, true]) {
        it(`${style} · ${street}${short ? ' · short stack' : ''}: only legal actions within [minRaise, stack]`, () => {
          const rng = createSeededRng(style.length * 7919 + street.length * 104729 + (short ? 31 : 0));
          for (let k = 0; k < 400; k++) {
            const ctx = randomContext(rng, style, street, short);
            const d = decideBotAction(ctx, rng);
            expectLegal(ctx, d);
            if (d.action === 'bet' || d.action === 'raise') {
              // Cross-check with the engine's own raise rule (lastFullRaise = minRaiseTo - highBet).
              const legal = evaluateRaiseLegality({
                currentHighBet: ctx.currentHighBet,
                lastFullRaiseSize: Math.max(ctx.bigBlind, ctx.minRaiseTo - ctx.currentHighBet),
                bigBlind: ctx.bigBlind,
                newTotalBet: d.amount!,
                isAllIn: d.amount === ctx.currentBet + ctx.stack,
              });
              expect(legal.isValid).toBe(true);
            }
          }
        });
      }
    }
  }

  it('legalizer clamps impossible wishes', () => {
    const base = { currentBet: 0, currentHighBet: 40, minRaiseTo: 80, stack: 1000, bigBlind: 20, canRaise: true };
    expect(legalizeBotAction({ action: 'check', weight: 'standard' }, base).action).toBe('fold');
    expect(legalizeBotAction({ action: 'bet', amount: 30, weight: 'aggressive' }, base)).toMatchObject({ action: 'raise', amount: 80 });
    expect(legalizeBotAction({ action: 'raise', amount: 99_999, weight: 'aggressive' }, base)).toMatchObject({ amount: 1000 });
    expect(legalizeBotAction({ action: 'raise', amount: 200, weight: 'aggressive' }, { ...base, canRaise: false }).action).toBe('call');
    expect(legalizeBotAction({ action: 'raise', amount: 200, weight: 'aggressive' }, { ...base, stack: 30 }).action).toBe('call');
    expect(legalizeBotAction({ action: 'fold', weight: 'easy-fold' }, { ...base, currentHighBet: 0 }).action).toBe('check');
    // Short stack below the min raise: exactly all-in.
    expect(legalizeBotAction({ action: 'raise', amount: 80, weight: 'aggressive' }, { ...base, stack: 60 })).toMatchObject({ amount: 60 });
    // Raise amounts land on whole chip steps (half big blinds for BB 20).
    const r = legalizeBotAction({ action: 'raise', amount: 137, weight: 'aggressive' }, base);
    expect(r.amount! % 10).toBe(0);
  });
});

describe('botBrain — play styles and think time', () => {
  const spot = (over: Partial<BotDecisionContext>): BotDecisionContext => ({
    style: 'tag',
    holeCards: ['AS', 'KS'],
    board: [],
    street: 'preflop',
    pot: 30,
    currentBet: 0,
    currentHighBet: 20,
    minRaiseTo: 40,
    stack: 2000,
    bigBlind: 20,
    canRaise: true,
    position: 'early',
    playersInHand: 6,
    raisesThisStreet: 0,
    wasPreflopAggressor: false,
    ...over,
  });

  it('opens premiums, folds trash, pushes short stacks', () => {
    const rng = createSeededRng(1);
    expect(decideBotAction(spot({}), rng).action).toBe('raise');
    for (const style of BOT_STYLES) {
      expect(decideBotAction(spot({ style, holeCards: ['7S', '2D'] }), rng).action).toBe('fold');
    }
    const push = decideBotAction(spot({ stack: 200, holeCards: ['AS', 'QS'] }), rng);
    expect(push).toMatchObject({ action: 'raise', amount: 200 });
  });

  it('nit folds without a hand; calling station calls down a middle pair', () => {
    const facing = { street: 'turn' as const, board: ['KD', '8C', '2S', '4H'] as CardCode[], currentHighBet: 60, minRaiseTo: 120, pot: 200, raisesThisStreet: 1 };
    for (let seed = 1; seed <= 20; seed++) {
      expect(decideBotAction(spot({ ...facing, style: 'nit', holeCards: ['QS', 'JH'] }), createSeededRng(seed)).action).toBe('fold');
      expect(decideBotAction(spot({ ...facing, style: 'calling-station', holeCards: ['8S', '6H'] }), createSeededRng(seed)).action).toBe('call');
    }
  });

  it('same seed, same decision (deterministic for tests)', () => {
    const ctx = spot({ street: 'flop', board: ['KH', '9H', '2C'], holeCards: ['AH', '5H'], currentHighBet: 0, minRaiseTo: 20, wasPreflopAggressor: true });
    const a = decideBotAction(ctx, createSeededRng(42));
    const b = decideBotAction(ctx, createSeededRng(42));
    expect(a).toEqual(b);
  });

  it('think time follows the three human-like bands', () => {
    const rng = createSeededRng(9);
    for (let i = 0; i < 200; i++) {
      const fold = computeBotThinkDelayMs({ action: 'fold', weight: 'easy-fold' }, 'preflop', rng);
      expect(fold).toBeGreaterThanOrEqual(600);
      expect(fold).toBeLessThanOrEqual(900);
      const call = computeBotThinkDelayMs({ action: 'call', weight: 'standard' }, 'flop', rng);
      expect(call).toBeGreaterThanOrEqual(800);
      expect(call).toBeLessThanOrEqual(1250);
      const raise = computeBotThinkDelayMs({ action: 'raise', amount: 100, weight: 'aggressive' }, 'turn', rng);
      expect(raise).toBeGreaterThanOrEqual(1100);
      expect(raise).toBeLessThanOrEqual(1650);
      const river = computeBotThinkDelayMs({ action: 'call', weight: 'hard' }, 'river', rng);
      expect(river).toBeGreaterThanOrEqual(1100);
      expect(river).toBeLessThanOrEqual(1650);
    }
  });
});

/* ----------------------------------------------------------------------------------------- */
/* Room integration                                                                          */
/* ----------------------------------------------------------------------------------------- */

function makeHarness(timings: Partial<TableTimings> = {}, seed = 7, rng = createSeededRng(seed), deckFactory: () => CardCode[] = createShuffledDeck) {
  const inbox = new Map<string, ServerMessage[]>();
  const table = new PokerTable({
    roomCode: 'CLUB-BOTS',
    deckFactory,
    botRng: rng,
    timings: { botThinkMs: 20, autoStartDelayMs: 100, showWindowMs: 200, showdownHoldMs: 200, runoutStepMs: 50, ...timings },
    transport: {
      send(connId, msg) {
        const list = inbox.get(connId) ?? [];
        list.push(JSON.parse(JSON.stringify(msg)) as ServerMessage);
        inbox.set(connId, list);
      },
    },
  });
  const h = {
    table,
    inbox,
    messages: (conn: string) => inbox.get(conn) ?? [],
    async connect(conn: string, params: Record<string, string> = {}) {
      await table.connect(conn, params);
    },
    async send(conn: string, msg: ClientMessage) {
      await table.handleRaw(conn, JSON.stringify(msg));
    },
    state(conn: string): PublicTableState {
      const syncs = h.messages(conn).filter((m) => m.type === 'state:sync');
      const last = syncs[syncs.length - 1];
      if (!last || last.type !== 'state:sync') throw new Error(`no state for ${conn}`);
      return last.state;
    },
    errors: (conn: string) => h.messages(conn).flatMap((m) => (m.type === 'error' ? [m.code] : [])),
    authId(conn: string): string | null {
      const a = h.messages(conn).filter((m) => m.type === 'session:auth');
      const last = a[a.length - 1];
      return last && last.type === 'session:auth' ? last.playerId : null;
    },
    async join(conn: string, seatIndex: number, name: string) {
      await h.send(conn, { type: 'seat:join', seatIndex, name });
    },
    bots: (conn: string) => h.state(conn).seats.filter((s) => s?.isBot),
    async tick(ms: number) {
      await vi.advanceTimersByTimeAsync(ms);
      await table.idle();
    },
    /** Lets time pass; the listed humans check when free, otherwise fold. Asserts no hole-card leak on every sync. */
    async play(ms: number, humans: Array<{ conn: string; seat: number }>, step = 50) {
      for (let t = 0; t < ms; t += step) {
        for (const { conn, seat } of humans) {
          const s = h.state(conn);
          if (s.activeSeatIndex === seat && s.street !== 'showdown' && s.street !== 'waiting') {
            const me = s.seats[seat]!;
            const action = me.currentBet >= s.currentHighBet ? 'check' : 'fold';
            await h.send(conn, { type: 'game:action', handId: s.handId, actionSeq: s.actionSeq, action });
          }
        }
        await h.tick(step);
      }
    },
  };
  return h;
}

const CREATE = { sb: '10', bb: '20', stack: '2000', timer: '25', seats: '6' };
const CREATE_BOTS = { ...CREATE, bots: '1' };

/** Every state:sync a connection ever received: bot hole cards only at showdown, never deck or style. */
function assertNoBotLeak(h: ReturnType<typeof makeHarness>, conn: string): number {
  let checked = 0;
  for (const m of h.messages(conn)) {
    if (m.type !== 'state:sync') continue;
    const raw = JSON.stringify(m.state);
    expect(raw).not.toContain('serverHoleCards');
    // The only "deck" allowed on the wire is a seat's card back (a cosmetic id), never the server's card deck.
    expect(raw.replace(/"deck":"deck_[a-z_]+"/g, '')).not.toContain('"deck"');
    expect(raw).not.toContain('botStyle');
    expect(raw).not.toMatch(/"(profile|items|archetype|handLimit|pace|sizing)":/);
    for (const seat of m.state.seats) {
      if (!seat?.isBot || !seat.holeCards) continue;
      const showdown = m.state.street === 'showdown' && seat.status !== 'folded';
      const shown = (seat.shownCardIndices?.length ?? 0) > 0;
      expect(showdown || shown).toBe(true);
      checked += 1;
    }
  }
  return checked;
}

describe('room — fill empty seats with bots', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('parses the setting from create params, JSON and the host message', () => {
    expect(parseSetupFromQuery({ ...CREATE, bots: '1' })?.fillEmptySeatsWithBots).toBe(true);
    expect(parseSetupFromJson({ fillEmptySeatsWithBots: true })?.fillEmptySeatsWithBots).toBe(true);
    expect(buildRoomConfig('X', null).fillEmptySeatsWithBots).toBe(false);
    expect(parseClientMessage(JSON.stringify({ type: 'host:setFillBots', enabled: true }))).toEqual({
      ok: true,
      msg: { type: 'host:setFillBots', enabled: true },
    });
    expect(parseClientMessage(JSON.stringify({ type: 'host:setFillBots', enabled: 'yes' })).ok).toBe(false);
  });

  it('fills every free seat, starts with 1 human + bots and never leaks bot hole cards', async () => {
    // Fixed cards as well: a bot that leaves exactly even has no ledger row, so the count below depends on the hands.
    const deckRng = createSeededRng(11);
    const h = makeHarness({}, 7, undefined, () => shuffled(deckRng));
    await h.connect('host', CREATE_BOTS);
    await h.connect('watch');
    expect(h.bots('watch')).toHaveLength(6); // all chairs taken, no hand: no human seated yet
    expect(h.state('watch').street).toBe('waiting');
    await h.tick(2000);
    expect(h.state('watch').street).toBe('waiting'); // bots never deal alone

    await h.join('host', 0, 'Luis');
    const s = h.state('host');
    expect(s.seats[0]!.isBot).toBeFalsy();
    expect(s.seats[0]!.isHost).toBe(true);
    expect(h.bots('host')).toHaveLength(5);
    for (const b of h.bots('host')) {
      expect(isBotName(b!.name)).toBe(true);
      expect(b!.isHost).toBe(false);
      expect(b!.stack).toBe(2000);
      expect(b!.isConnected).toBe(true);
      expect(h.table.whoIs(b!.playerId)).toMatchObject({ kind: 'simulated', name: b!.name });
      expect(h.table.debugBotStyle(b!.seatIndex)).toMatch(/^(tag|lag|calling-station|nit)$/);
      // Bots wear a fixed look of pieces a player can wear too (party/botLook.ts); the table shows it like any seat's.
      for (const id of [b!.frame, b!.deck, b!.chips, b!.badge, b!.title, b!.win]) {
        if (id) expect(id === 'frame_weekpass_gold' || canEquip(id), id).toBe(true);
      }
      if (b!.throw) expect(canEquip(throwItemId(b!.throw)), b!.throw).toBe(true);
    }
    expect(new Set(h.bots('host').map((b) => b!.name)).size).toBe(5);

    await h.play(400, [{ conn: 'host', seat: 0 }]);
    expect(h.state('host').handId).not.toBe('');
    await h.play(15_000, [{ conn: 'host', seat: 0 }]);
    const hands = Number(h.state('host').handId.split('-')[0]);
    expect(hands).toBeGreaterThanOrEqual(3); // bots act on their own, hands keep coming

    // Ledger rows carry the bot tag; chips are conserved.
    const ledger = h.state('watch').ledger;
    expect(ledger.filter((l) => l.isBot).length).toBeGreaterThanOrEqual(5);
    expect(ledger.find((l) => l.name === 'Luis')!.isBot).toBeFalsy();
    const totalIn = ledger.reduce((a, l) => a + l.totalBuyIn, 0);
    const totalNow = ledger.reduce((a, l) => a + l.currentStack, 0);
    expect(totalNow).toBe(totalIn);

    assertNoBotLeak(h, 'host');
    assertNoBotLeak(h, 'watch');
    h.table.dispose();
  });

  it('a human never sees a bot hole card before the showdown, even while acting against it', async () => {
    const h = makeHarness({}, 3);
    await h.connect('host', CREATE_BOTS);
    await h.join('host', 0, 'Luis');
    await h.connect('watch');
    // Human calls everything down so hands reach showdowns.
    for (let t = 0; t < 30_000; t += 50) {
      const s = h.state('host');
      if (s.activeSeatIndex === 0 && s.street !== 'showdown' && s.street !== 'waiting') {
        const me = s.seats[0]!;
        const action = me.currentBet >= s.currentHighBet ? 'check' : 'call';
        await h.send('host', { type: 'game:action', handId: s.handId, actionSeq: s.actionSeq, action });
      }
      await h.tick(50);
    }
    const showdownCards = assertNoBotLeak(h, 'host') + assertNoBotLeak(h, 'watch');
    expect(showdownCards).toBeGreaterThan(0); // showdowns did happen, and only then were bot cards visible
    h.table.dispose();
  });

  it('host switches bots on live; only the host may', async () => {
    const h = makeHarness();
    await h.connect('host', CREATE);
    await h.join('host', 0, 'Luis');
    await h.connect('guest');
    await h.join('guest', 1, 'Mara');
    expect(h.bots('host')).toHaveLength(0);
    await h.send('guest', { type: 'host:setFillBots', enabled: true });
    expect(h.errors('guest')).toContain('NOT_HOST');
    await h.send('host', { type: 'host:setFillBots', enabled: true });
    expect(h.state('host').config.fillEmptySeatsWithBots).toBe(true);
    expect(h.bots('host')).toHaveLength(4);
    await h.play(300, [{ conn: 'host', seat: 0 }, { conn: 'guest', seat: 1 }]);
    expect(h.state('host').street).not.toBe('waiting'); // auto-started without "Nächste Hand starten"
    h.table.dispose();
  });

  it('switching off removes idle bots at once and the rest right after their hand', async () => {
    const h = makeHarness();
    await h.connect('host', CREATE_BOTS);
    await h.join('host', 0, 'Luis');
    await h.tick(150); // hand dealt
    const s = h.state('host');
    expect(s.street).toBe('preflop');
    await h.send('host', { type: 'host:setFillBots', enabled: false });
    const during = h.state('host');
    expect(during.config.fillEmptySeatsWithBots).toBe(false);
    // Bots still holding cards finish the hand; nobody new is added.
    for (const b of during.seats.filter((x) => x?.isBot)) expect(b!.hasCards && b!.status !== 'folded').toBe(true);
    await h.play(20_000, [{ conn: 'host', seat: 0 }]);
    const after = h.state('host');
    expect(after.seats.filter((x) => x?.isBot)).toHaveLength(0);
    expect(after.street).toBe('waiting'); // a lone human: no further hands
    expect(h.table.debugBotTimerPending()).toBe(false);
    h.table.dispose();
  });

  it('switching off between hands clears all bots immediately', async () => {
    const h = makeHarness({ autoStartDelayMs: 5000 });
    await h.connect('host', CREATE_BOTS);
    await h.join('host', 0, 'Luis');
    expect(h.bots('host')).toHaveLength(5);
    await h.send('host', { type: 'host:setFillBots', enabled: false });
    expect(h.bots('host')).toHaveLength(0);
    await h.tick(6000);
    expect(h.state('host').street).toBe('waiting');
    h.table.dispose();
  });

  it('a spectator takes a bot seat at once between hands', async () => {
    const h = makeHarness();
    await h.connect('host', CREATE_BOTS);
    await h.connect('mara');
    const botSeat = h.state('mara').seats[3]!;
    expect(botSeat.isBot).toBe(true);
    await h.join('mara', 3, 'Mara');
    const seat = h.state('mara').seats[3]!;
    expect(seat.isBot).toBeFalsy();
    expect(seat.name).toBe('Mara');
    expect(seat.stack).toBe(2000);
    expect(h.bots('mara')).toHaveLength(5);
    h.table.dispose();
  });

  it('mid-hand the bot seat is reserved and handed over right after the hand', async () => {
    const h = makeHarness();
    await h.connect('host', CREATE_BOTS);
    await h.join('host', 0, 'Luis');
    await h.tick(150);
    const s = h.state('host');
    expect(s.street).toBe('preflop');
    const target = s.seats.find((x) => x?.isBot && x.hasCards)!;
    await h.connect('mara');
    await h.join('mara', target.seatIndex, 'Mara');
    expect(h.errors('mara')).toContain('SEAT_RESERVED');
    const reserved = h.state('mara').seats[target.seatIndex]!;
    expect(reserved.isBot).toBe(true);
    expect(reserved.reservedForPlayerId).toBeTruthy();
    // A second spectator cannot grab the same chair.
    await h.connect('olli');
    await h.join('olli', target.seatIndex, 'Olli');
    expect(h.errors('olli')).toContain('SEAT_TAKEN');

    const handId = s.handId;
    for (let t = 0; t < 30_000 && h.state('mara').seats[target.seatIndex]?.isBot; t += 50) {
      await h.play(50, [{ conn: 'host', seat: 0 }]);
    }
    const now = h.state('mara');
    expect(now.handId).not.toBe('');
    const seat = now.seats[target.seatIndex]!;
    expect(seat.isBot).toBeFalsy();
    expect(seat.name).toBe('Mara');
    expect(h.authId('mara')).toBe(reserved.reservedForPlayerId);
    expect(Number(now.handId.split('-')[0])).toBeGreaterThanOrEqual(Number(handId.split('-')[0]));
    h.table.dispose();
  });

  it('a spectator keeps a started game alive until the last connection leaves', async () => {
    const h = makeHarness();
    await h.connect('host', CREATE_BOTS);
    await h.join('host', 0, 'Luis');
    await h.connect('mara');
    await h.join('mara', 2, 'Mara');
    expect(h.state('host').seats[2]!.isBot).toBeFalsy();
    await h.play(2000, [{ conn: 'host', seat: 0 }, { conn: 'mara', seat: 2 }]);
    await h.send('mara', { type: 'seat:leave' });
    expect(h.state('host').seats[2]!.isBot).toBe(true);

    await h.send('host', { type: 'seat:leave' });
    await h.connect('watch');
    expect(h.state('watch').seats.every((x) => x?.isBot)).toBe(true);
    const handId = h.state('watch').handId;
    await h.tick(3500);
    expect(h.state('watch').handId).not.toBe(handId);
    for (const id of ['watch', 'host', 'mara']) await h.table.disconnect(id);
    await h.tick(60_000);
    expect(h.table.viewFor(null).street).toBe('waiting');
    expect(h.table.debugBotTimerPending()).toBe(false);
    h.table.dispose();
  });

  it('bot names skip human names and step aside for a newcomer with the same name', async () => {
    const h = makeHarness();
    await h.connect('host', CREATE);
    await h.join('host', 0, 'Kenji');
    await h.send('host', { type: 'host:setFillBots', enabled: true });
    expect(h.bots('host').map((b) => b!.name)).not.toContain('Kenji');
    const botName = h.bots('host')[0]!.name;
    const seatOfBot = h.bots('host')[1]!.seatIndex;
    await h.send('host', { type: 'host:setFillBots', enabled: false });
    await h.send('host', { type: 'host:setFillBots', enabled: true });
    await h.connect('twin');
    // Any free name collision: join a chair under a current bot's name.
    const current = h.bots('host').map((b) => b!.name);
    const takenName = current.includes(botName) ? botName : current[0]!;
    await h.join('twin', seatOfBot, takenName);
    const names = h.state('host').seats.filter(Boolean).map((x) => x!.name.toLowerCase());
    expect(names.filter((n) => n === takenName.toLowerCase())).toHaveLength(1);
    h.table.dispose();
  });

  it('busted bots rebuy to the standard buy-in before the next hand (ledger rebuy)', async () => {
    const h = makeHarness({ autoStartDelayMs: 100 });
    await h.connect('host', CREATE_BOTS);
    await h.join('host', 0, 'Luis');
    const server = h.table.debugServerState();
    const bot = server.seats[1]!;
    bot.stack = 0; // busted (sits out the first hand: no chips)
    await h.play(30_000, [{ conn: 'host', seat: 0 }]);
    const row = h.state('host').ledger.find((l) => l.playerId === bot.playerId)!;
    expect(row.isBot).toBe(true);
    expect(row.rebuyCount).toBeGreaterThanOrEqual(1);
    expect(row.totalBuyIn).toBeGreaterThanOrEqual(4000);
    h.table.dispose();
  });

  it('emits at most one greeting in the first four seconds and drops stale timers on pause', async () => {
    for (const paused of [false, true]) {
      const h = makeHarness({ botThinkMs: 8000 }, 7, () => 0);
      await h.connect('host', CREATE_BOTS);
      await h.join('host', 0, 'Luis');
      await h.tick(200);
      if (paused) await h.send('host', { type: 'admin:pause', paused: true });
      await h.tick(4000);
      expect(h.messages('host').filter(m => m.type === 'emoji:broadcast')).toHaveLength(0);
      await h.tick(600);
      const events = h.messages('host').filter(m => m.type === 'emoji:broadcast');
      expect(events).toHaveLength(paused ? 0 : 1);
      if (!paused) expect(events[0]).toMatchObject({ emojiId: 'clap' });
      h.table.dispose();
    }
  });

  it('uses a real earned throw once after losing with aces and retires only after showdown', async () => {
    // Dealt in order BB (bot), button (host), burn, flop, burn, turn, burn, river.
    const top: CardCode[] = ['AS','KC','AD','KD','2S','KH','7D','4H','6H','3S','8D','9C'];
    let roll = .65; // LAG, no greeting
    const h = makeHarness({ showdownHoldMs: 5000, botArrivalMs: 8000 }, 7, () => roll,
      () => [...top, ...createShuffledDeck().filter(c => !top.includes(c))]);
    await h.connect('host', { ...CREATE_BOTS, seats: '2' });
    await h.join('host', 0, 'Luis');
    await h.tick(150);
    const hand = h.state('host');
    const old = hand.seats[1]!.playerId;
    expect(h.table.debugBotStyle(1)).toBe('lag');
    roll = .1; // accepted reaction and throwable
    await h.send('host', { type: 'game:action', handId: hand.handId, actionSeq: hand.actionSeq, action: 'allin' });
    await h.tick(500);
    expect(h.state('host').lastHandLog?.winners[0]?.name).toBe('Luis');
    expect(h.state('host').seats[1]?.stack).toBe(0);
    const throws = () => h.messages('host').filter(m => m.type === 'table:tomatoThrown');
    expect(throws()).toHaveLength(0);
    await h.tick(3000);
    expect(throws()).toEqual([expect.objectContaining({ fromSeatIndex: 1, targetSeatIndex: 0 })]);
    expect(h.state('host').seats[1]?.playerId).toBe(old);
    await h.tick(2200);
    expect(h.state('host').seats[1]).toBeNull();
    expect(throws()).toHaveLength(1);
    expect(h.state('host').ledger.find(l => l.playerId === old)?.currentStack).toBe(0);
    h.table.dispose();
  });

  it('rotates a dealt-in deep stack after settlement and protects the replacement slot', async () => {
    for (const claim of [false, true]) {
      const h = makeHarness({ botArrivalMs: 1500, botThinkMs: 5000 });
      await h.connect('host', { ...CREATE_BOTS, seats: '2' });
      await h.join('host', 0, 'Luis');
      const old = h.table.debugServerState().seats[1]!;
      old.stack = 5200;
      await h.tick(150);
      const hand = h.state('host');
      await h.send('host', { type: 'game:action', handId: hand.handId, actionSeq: hand.actionSeq, action: 'fold' });
      expect(h.state('host').seats[1]?.playerId).toBe(old.playerId);
      await h.tick(300);
      expect(h.state('host').seats[1]).toBeNull();
      if (claim) {
        await h.connect('guest');
        await h.join('guest', 1, 'Gast');
      }
      await h.tick(1600);
      const seat = h.state('host').seats[1]!;
      expect(seat.playerId).not.toBe(old.playerId);
      if (claim) expect(seat.name).toBe('Gast');
      else expect(seat.isBot).toBe(true);
      expect(h.state('host').ledger.some(r => r.playerId === old.playerId)).toBe(true);
      h.table.dispose();
    }
  });

  it('pause and dispose clear the pending bot move', async () => {
    const h = makeHarness({ botThinkMs: 5000 });
    await h.connect('host', CREATE_BOTS);
    await h.join('host', 0, 'Luis');
    for (let t = 0; t < 3000 && !h.table.debugBotTimerPending(); t += 50) await h.play(50, [{ conn: 'host', seat: 0 }]);
    expect(h.table.debugBotTimerPending()).toBe(true);
    const before = h.state('host').actionSeq;
    await h.send('host', { type: 'admin:pause', paused: true });
    expect(h.table.debugBotTimerPending()).toBe(false);
    await h.tick(10_000);
    expect(h.state('host').actionSeq).toBe(before); // nothing fired while paused
    await h.send('host', { type: 'admin:pause', paused: false });
    expect(h.table.debugBotTimerPending()).toBe(true);
    h.table.dispose();
    expect(h.table.debugBotTimerPending()).toBe(false);
  });
});

describe('ledger — no ghost or duplicate bot rows', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const names = (s: PublicTableState) => s.ledger.map((l) => l.name.toLowerCase());

  it('bots that leave exactly even leave no row behind, however often the seats are refilled', async () => {
    const h = makeHarness();
    await h.connect('host', CREATE);
    await h.join('host', 0, 'Luis');
    for (let i = 0; i < 4; i++) {
      await h.send('host', { type: 'host:setFillBots', enabled: true });
      await h.send('host', { type: 'host:setFillBots', enabled: false });
    }
    await h.send('host', { type: 'host:setFillBots', enabled: true });
    const s = h.state('host');
    const seatedBots = s.seats.filter((x) => x?.isBot).map((x) => x!.playerId).sort();
    expect(s.ledger.filter((l) => l.isBot).map((l) => l.playerId).sort()).toEqual(seatedBots);
    expect(new Set(names(s)).size).toBe(s.ledger.length);
    expect(new Set(s.ledger.map((l) => l.playerId)).size).toBe(s.ledger.length);
    h.table.dispose();
  });

  it('a departed bot with a real result keeps its row, and no new bot reuses its name', async () => {
    const h = makeHarness();
    await h.connect('host', CREATE);
    await h.join('host', 0, 'Luis');
    await h.send('host', { type: 'host:setFillBots', enabled: true });
    const server = h.table.debugServerState();
    const winner = server.seats.find((x) => x?.isBot)!;
    winner.stack += 150; // left the table up +150
    const winnerName = winner.name;
    await h.send('host', { type: 'host:setFillBots', enabled: false });
    for (let i = 0; i < 3; i++) {
      await h.send('host', { type: 'host:setFillBots', enabled: true });
      await h.send('host', { type: 'host:setFillBots', enabled: false });
    }
    await h.send('host', { type: 'host:setFillBots', enabled: true });
    const s = h.state('host');
    const row = s.ledger.find((l) => l.playerId === winner.playerId)!;
    expect(row.netProfit).toBe(150);
    expect(s.seats.filter((x) => x?.isBot).map((x) => x!.name)).not.toContain(winnerName);
    expect(names(s).filter((n) => n === winnerName.toLowerCase())).toHaveLength(1);
    expect(new Set(names(s)).size).toBe(s.ledger.length);
    h.table.dispose();
  });
});
