import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PokerTable, type TableTimings } from '../party/pokerTable';
import { parseClientMessage } from '../party/clientMessages';
import { createCasualEconomyAdapter } from '../src/engine/economyHooks';
import { createShuffledDeck } from '../src/engine/pokerEngine';
import type { CompletedHandRecord, EconomyAdapter } from '../src/types/economy';
import type {
  CardCode,
  ClientMessage,
  PlayerActionType,
  PublicTableState,
  ServerMessage,
} from '../src/types/protocol';

/* ----------------------------------------------------------------------------------------- */
/* Harness                                                                                   */
/* ----------------------------------------------------------------------------------------- */

const ALL_CARDS: CardCode[] = (() => {
  const out: CardCode[] = [];
  for (const s of ['S', 'H', 'D', 'C']) for (const r of 'AKQJT98765432') out.push(`${r}${s}` as CardCode);
  return out;
})();

/**
 * Builds a deck that deals `holes` (in deal order: clockwise starting left of the button)
 * and then burns + flop(3), burn + turn, burn + river from `board`.
 */
function riggedDeck(holes: Array<[CardCode, CardCode]>, board: CardCode[]): CardCode[] {
  const used = new Set<CardCode>([...holes.flat(), ...board]);
  const filler = ALL_CARDS.filter((c) => !used.has(c));
  const deck: CardCode[] = [];
  for (let r = 0; r < 2; r++) for (const h of holes) deck.push(h[r]);
  deck.push(filler.shift()!, board[0], board[1], board[2]);
  deck.push(filler.shift()!, board[3]);
  deck.push(filler.shift()!, board[4]);
  deck.push(...filler);
  expect(new Set(deck).size).toBe(52);
  return deck;
}

interface HarnessOptions {
  decks?: CardCode[][];
  timings?: Partial<TableTimings>;
}

function makeHarness(opts: HarnessOptions = {}) {
  const inbox = new Map<string, ServerMessage[]>();
  const records: CompletedHandRecord[] = [];
  const base = createCasualEconomyAdapter((r) => records.push(r));
  const economy = {
    mode: base.mode,
    onPlayerBuyIn: vi.fn(base.onPlayerBuyIn),
    onPlayerCashOut: vi.fn(base.onPlayerCashOut),
    calculateRake: vi.fn(base.calculateRake),
    onHandCompleted: vi.fn(base.onHandCompleted),
  } satisfies EconomyAdapter;
  const decks = [...(opts.decks ?? [])];

  const table = new PokerTable({
    roomCode: 'CLUB-TEST',
    economy,
    deckFactory: () => decks.shift() ?? createShuffledDeck(),
    timings: opts.timings,
    transport: {
      send(connId, msg) {
        // Serialize exactly like the PartyKit transport does.
        const list = inbox.get(connId) ?? [];
        list.push(JSON.parse(JSON.stringify(msg)) as ServerMessage);
        inbox.set(connId, list);
      },
    },
  });

  const h = {
    table,
    economy,
    records,
    inbox,
    async connect(conn: string, params: Record<string, string> = {}) {
      await table.connect(conn, params);
    },
    async disconnect(conn: string) {
      await table.disconnect(conn);
    },
    async send(conn: string, msg: ClientMessage) {
      await table.handleRaw(conn, JSON.stringify(msg));
    },
    messages(conn: string): ServerMessage[] {
      return inbox.get(conn) ?? [];
    },
    state(conn: string): PublicTableState {
      const syncs = h.messages(conn).filter((m) => m.type === 'state:sync');
      const last = syncs[syncs.length - 1];
      if (!last || last.type !== 'state:sync') throw new Error(`no state for ${conn}`);
      return last.state;
    },
    errors(conn: string): string[] {
      return h.messages(conn).flatMap((m) => (m.type === 'error' ? [m.code] : []));
    },
    lastError(conn: string): string | undefined {
      const e = h.errors(conn);
      return e[e.length - 1];
    },
    auth(conn: string) {
      const a = h.messages(conn).filter((m) => m.type === 'session:auth');
      const last = a[a.length - 1];
      if (!last || last.type !== 'session:auth') throw new Error(`no auth for ${conn}`);
      return last;
    },
    async join(conn: string, seatIndex: number, name: string, extra: Partial<Extract<ClientMessage, { type: 'seat:join' }>> = {}) {
      await h.send(conn, { type: 'seat:join', seatIndex, name, ...extra });
    },
    async act(conn: string, action: PlayerActionType, amount?: number) {
      const s = h.state(conn);
      await h.send(conn, { type: 'game:action', handId: s.handId, actionSeq: s.actionSeq, action, amount });
    },
    seat(conn: string, seatIndex: number) {
      return h.state(conn).seats[seatIndex]!;
    },
    async tick(ms: number) {
      await vi.advanceTimersByTimeAsync(ms);
      await table.idle();
    },
  };
  return h;
}

type Harness = ReturnType<typeof makeHarness>;

const CREATE = { sb: '10', bb: '20', stack: '2000', timer: '25', seats: '6' };

/** Creator 'a' at seat 0 (host), plus b at 1, c at 2 (if count = 3). Also a spectator 'spec'. */
async function setupTable(h: Harness, count: 2 | 3, create: Record<string, string> = CREATE) {
  await h.connect('a', create);
  await h.connect('b');
  if (count === 3) await h.connect('c');
  await h.connect('spec');
  await h.join('a', 0, 'Anna');
  await h.join('b', 1, 'Ben');
  if (count === 3) await h.join('c', 2, 'Cleo');
  const ids = {
    a: h.auth('a').playerId,
    b: h.auth('b').playerId,
    c: count === 3 ? h.auth('c').playerId : '',
  };
  return ids;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-14T20:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
});

/* ----------------------------------------------------------------------------------------- */
/* Tests                                                                                     */
/* ----------------------------------------------------------------------------------------- */

describe('PokerTable — room setup, seats & host', () => {
  it('applies the creator config from query params, makes the creator host and never broadcasts a password hash', async () => {
    const h = makeHarness();
    await h.connect('a', { ...CREATE, pw: 'pizza' });
    await h.connect('b');
    await h.join('b', 3, 'Ben');
    expect(h.lastError('b')).toBe('PASSWORD_REQUIRED');
    await h.join('b', 3, 'Ben', { password: 'falsch' });
    expect(h.lastError('b')).toBe('WRONG_PASSWORD');
    await h.join('b', 3, 'Ben', { password: 'pizza' });
    await h.join('a', 0, 'Anna', { password: 'pizza' });

    const s = h.state('b');
    expect(s.config).toMatchObject({ mode: 'casual', smallBlind: 10, bigBlind: 20, startingStack: 2000, turnTimerSec: 25, maxSeats: 6 });
    expect(s.seats).toHaveLength(6);
    expect(s.seats[0]?.isHost).toBe(true); // creator is host even though Ben sat first
    expect(s.seats[3]?.isHost).toBe(false);
    expect(JSON.stringify(h.inbox)).not.toMatch(/passwordHash|pizza/);
    expect(h.table.getRoomInfo()).toMatchObject({ configured: true, hasPassword: true, seatsTaken: 2 });

    // A later connection with different create params cannot reconfigure the room.
    await h.connect('x', { sb: '500', bb: '1000' });
    expect(h.state('x').config.bigBlind).toBe(20);
  });

  it('rejects taken seats, invalid seats, double seating and non-host admin commands', async () => {
    const h = makeHarness();
    await setupTable(h, 2);
    await h.connect('d');
    await h.join('d', 1, 'Dora');
    expect(h.lastError('d')).toBe('SEAT_TAKEN');
    await h.join('d', 42, 'Dora');
    expect(h.lastError('d')).toBe('INVALID_SEAT');
    await h.join('a', 4, 'Anna2');
    expect(h.lastError('a')).toBe('ALREADY_SEATED');
    await h.send('b', { type: 'admin:startHand' });
    expect(h.lastError('b')).toBe('NOT_HOST');
    await h.send('spec', { type: 'game:requestRebuy', amount: 100 });
    expect(h.lastError('spec')).toBe('NOT_SEATED');
  });

  it('rejects malformed frames before they reach game logic', async () => {
    expect(parseClientMessage('nope')).toMatchObject({ ok: false, code: 'BAD_MESSAGE' });
    expect(parseClientMessage(JSON.stringify({ type: 'game:action', handId: 'h', actionSeq: 1, action: 'steal' }))).toMatchObject({ ok: false });
    expect(parseClientMessage(JSON.stringify({ type: 'game:action', handId: 'h', actionSeq: 1, action: 'raise', amount: 1.5 }))).toMatchObject({ ok: false });
    expect(parseClientMessage(JSON.stringify({ type: 'hack:dealMeAces' }))).toMatchObject({ ok: false, code: 'UNKNOWN_MESSAGE' });
    expect(parseClientMessage('x'.repeat(5000))).toMatchObject({ ok: false });
    const h = makeHarness();
    await h.connect('a');
    await h.table.handleRaw('a', '{"type":');
    expect(h.lastError('a')).toBe('BAD_MESSAGE');
  });
});

describe('PokerTable — hand state machine', () => {
  it('plays a full 3-handed hand preflop → flop → turn → river → showdown and deals the next hand', async () => {
    // Button seat 0 -> deal order: seat1 (Ben), seat2 (Cleo), seat0 (Anna)
    const deck = riggedDeck(
      [['2C', '7D'], ['KS', 'KD'], ['AH', 'AD']],
      ['AS', '8C', '4D', 'JH', '3S']
    );
    const h = makeHarness({ decks: [deck] });
    const ids = await setupTable(h, 3);
    await h.send('a', { type: 'admin:startHand' });

    let s = h.state('spec');
    expect(s.street).toBe('preflop');
    expect([s.dealerSeatIndex, s.sbSeatIndex, s.bbSeatIndex, s.activeSeatIndex]).toEqual([0, 1, 2, 0]);
    expect(s.potTotal).toBe(30);
    expect(s.currentHighBet).toBe(20);
    expect(s.minRaiseTo).toBe(40);
    expect(s.turnDeadlineTs).toBe(Date.now() + 25_000);
    expect(h.seat('a', 0).holeCards).toEqual(['AH', 'AD']);

    await h.act('a', 'call');
    await h.act('b', 'call');
    await h.act('c', 'check'); // BB option
    s = h.state('spec');
    expect(s.street).toBe('flop');
    expect(s.board).toEqual(['AS', '8C', '4D']);
    expect(s.activeSeatIndex).toBe(1); // first live seat left of the button
    expect(s.sidePots).toEqual([{ amount: 60, eligiblePlayerIds: [ids.a, ids.b, ids.c] }]);

    await h.act('b', 'check');
    await h.act('c', 'bet', 40);
    await h.act('a', 'raise', 120);
    await h.act('b', 'fold');
    await h.act('c', 'call');
    s = h.state('spec');
    expect(s.street).toBe('turn');
    expect(s.potTotal).toBe(300);
    expect(s.board).toHaveLength(4);

    await h.act('c', 'check');
    await h.act('a', 'check');
    expect(h.state('spec').street).toBe('river');
    await h.act('c', 'check');
    await h.act('a', 'bet', 100);
    await h.act('c', 'call');

    s = h.state('b');
    expect(s.street).toBe('showdown');
    expect(s.seats[0]?.holeCards).toEqual(['AH', 'AD']); // legal showdown reveal
    expect(s.seats[2]?.holeCards).toEqual(['KS', 'KD']);
    expect(h.state('a').seats[1]?.holeCards).toBeNull(); // folded hand stays hidden
    expect(s.seats.map((x) => x?.stack ?? null)).toEqual([2260, 1980, 1760, null, null, null]);
    expect(s.lastHandLog?.winners).toEqual([{ playerId: ids.a, name: 'Anna', amount: 500, handName: 'Three of a Kind' }]);
    expect(s.lastHandLog?.actions.map((x) => `${x.street}:${x.seatIndex}:${x.action}:${x.amount}`)).toEqual([
      'preflop:0:call:20', 'preflop:1:call:10', 'preflop:2:check:0',
      'flop:1:check:0', 'flop:2:bet:40', 'flop:0:raise:120', 'flop:1:fold:0', 'flop:2:call:80',
      'turn:2:check:0', 'turn:0:check:0',
      'river:2:check:0', 'river:0:bet:100', 'river:2:call:100',
    ]);
    expect(s.ledger.find((l) => l.playerId === ids.a)).toMatchObject({ totalBuyIn: 2000, currentStack: 2260, netProfit: 260 });

    const rec = h.records[0];
    expect(rec).toMatchObject({ mode: 'casual', sawFlop: true, reachedShowdown: true, potTotal: 500, rakeCollected: 0, playerCount: 3, dealerSeatIndex: 0, board: ['AS', '8C', '4D', 'JH', '3S'] });
    expect(rec.actions).toHaveLength(13);

    // Showdown hold, then the button moves and the next hand is dealt automatically.
    await h.tick(5000);
    s = h.state('spec');
    expect(s.street).toBe('preflop');
    expect(s.handId).not.toBe(rec.handId);
    expect([s.dealerSeatIndex, s.sbSeatIndex, s.bbSeatIndex]).toEqual([1, 2, 0]);
  });

  it('applies the heads-up rule: button posts SB, acts first preflop and last postflop', async () => {
    const h = makeHarness();
    await setupTable(h, 2);
    await h.send('a', { type: 'admin:startHand' });
    let s = h.state('spec');
    expect([s.dealerSeatIndex, s.sbSeatIndex, s.bbSeatIndex, s.activeSeatIndex]).toEqual([0, 0, 1, 0]);
    expect(s.seats[0]?.currentBet).toBe(10);
    await h.act('a', 'call');
    expect(h.state('spec').activeSeatIndex).toBe(1); // BB option
    await h.act('b', 'check');
    s = h.state('spec');
    expect(s.street).toBe('flop');
    expect(s.activeSeatIndex).toBe(1); // BB first postflop
  });

  it('builds main + side pot on a 3-way all-in, tables the hands and runs the board out', async () => {
    // Stacks: Anna 1000, Ben 2000, Cleo 3000 (via approved rebuys). Deal order 1,2,0.
    const deck = riggedDeck(
      [['KS', 'KH'], ['QS', 'QH'], ['AS', 'AH']],
      ['2C', '7D', '9H', '3S', '5D']
    );
    const h = makeHarness({ decks: [deck] });
    const ids = await setupTable(h, 3, { ...CREATE, stack: '1000' });
    await h.send('b', { type: 'game:requestRebuy', amount: 1000 });
    await h.send('c', { type: 'game:requestRebuy', amount: 2000 });
    expect(h.state('a').pendingRebuys.map((r) => r.amount)).toEqual([1000, 2000]);
    await h.send('a', { type: 'admin:approveRebuy', playerId: ids.b, approved: true });
    await h.send('a', { type: 'admin:approveRebuy', playerId: ids.c, approved: true });
    let s = h.state('spec');
    expect(s.pendingRebuys).toEqual([]);
    expect(s.seats.slice(0, 3).map((x) => x?.stack)).toEqual([1000, 2000, 3000]);
    expect(s.ledger.find((l) => l.playerId === ids.c)).toMatchObject({ totalBuyIn: 3000, rebuyCount: 1 });

    await h.send('a', { type: 'admin:startHand' });
    await h.act('a', 'allin'); // 1000
    await h.act('b', 'allin'); // 2000
    await h.act('c', 'call'); // 2000, 1000 behind -> betting closed
    s = h.state('spec');
    expect(s.activeSeatIndex).toBeNull();
    expect(s.sidePots).toEqual([
      { amount: 3000, eligiblePlayerIds: [ids.a, ids.b, ids.c] },
      { amount: 2000, eligiblePlayerIds: [ids.b, ids.c] },
    ]);
    // All-in & betting complete: live hands are tabled for everybody, even spectators.
    expect(s.seats[0]?.holeCards).toEqual(['AS', 'AH']);
    expect(s.seats[1]?.holeCards).toEqual(['KS', 'KH']);
    expect(s.board).toEqual([]);

    await h.tick(1200);
    expect(h.state('spec').board).toHaveLength(3);
    await h.tick(1200);
    expect(h.state('spec').board).toHaveLength(4);
    await h.tick(1200);
    s = h.state('spec');
    expect(s.street).toBe('showdown');
    expect(s.seats.slice(0, 3).map((x) => x?.stack)).toEqual([3000, 2000, 1000]);
    expect(s.lastHandLog?.winners).toEqual([
      { playerId: ids.a, name: 'Anna', amount: 3000, handName: 'One Pair' },
      { playerId: ids.b, name: 'Ben', amount: 2000, handName: 'One Pair' },
    ]);
    // The flop was dealt during the runout, so sawFlop is true (matters for No-Flop-No-Drop rake).
    expect(h.records[0]).toMatchObject({ sawFlop: true, reachedShowdown: true, potTotal: 5000 });
  });

  it('short all-in does NOT reopen the betting for a player who already acted', async () => {
    const h = makeHarness();
    const ids = await setupTable(h, 3, { ...CREATE, stack: '200' });
    await h.send('a', { type: 'game:requestRebuy', amount: 1000 });
    await h.send('c', { type: 'game:requestRebuy', amount: 1000 });
    await h.send('a', { type: 'admin:approveRebuy', playerId: ids.a, approved: true });
    await h.send('a', { type: 'admin:approveRebuy', playerId: ids.c, approved: true });
    await h.send('a', { type: 'admin:startHand' });

    await h.act('a', 'raise', 30);
    expect(h.lastError('a')).toBe('RAISE_TOO_SMALL');
    await h.act('a', 'raise', 120); // full raise (+100)
    await h.act('b', 'allin'); // 200 total: +80 is a short all-in
    let s = h.state('spec');
    expect(s.currentHighBet).toBe(200);
    expect(s.minRaiseTo).toBe(300);
    await h.act('c', 'call'); // Cleo had not acted yet; she calls 200
    expect(h.state('spec').activeSeatIndex).toBe(0);

    await h.act('a', 'raise', 400);
    expect(h.lastError('a')).toBe('RAISE_NOT_ALLOWED');
    await h.act('a', 'allin');
    expect(h.lastError('a')).toBe('RAISE_NOT_ALLOWED');
    await h.act('a', 'call');
    s = h.state('spec');
    expect(s.street).toBe('flop');
    expect(s.potTotal).toBe(600);
    expect(s.seats[0]?.stack).toBe(1000);
    expect(s.activeSeatIndex).toBe(2); // Ben all-in -> Cleo first
  });
});

describe('PokerTable — validation & anti-cheat', () => {
  it('rejects an out-of-turn action without changing state', async () => {
    const h = makeHarness();
    await setupTable(h, 3);
    await h.send('a', { type: 'admin:startHand' });
    const before = h.state('spec');
    await h.act('b', 'call'); // Anna (UTG) is to act
    expect(h.lastError('b')).toBe('NOT_YOUR_TURN');
    const after = h.state('spec');
    expect(after.actionSeq).toBe(before.actionSeq);
    expect(after.seats[1]?.currentBet).toBe(10);
    expect(h.table.debugServerState().seats[1]?.stack).toBe(1990);
  });

  it('drops duplicate / stale actions via handId + actionSeq', async () => {
    const h = makeHarness();
    await setupTable(h, 3);
    await h.send('a', { type: 'admin:startHand' });
    const s = h.state('a');
    const msg: ClientMessage = { type: 'game:action', handId: s.handId, actionSeq: s.actionSeq, action: 'call' };
    await h.send('a', msg);
    await h.send('a', msg); // double click / network retry
    expect(h.lastError('a')).toBe('STALE_ACTION');
    await h.send('b', { ...msg, actionSeq: s.actionSeq + 1, handId: 'other-hand' });
    expect(h.lastError('b')).toBe('STALE_ACTION');
    expect(h.state('spec').seats[0]?.stack).toBe(1980);
    expect(h.state('spec').potTotal).toBe(50);
  });

  it('never leaks the deck or opponents’ hole cards to any connection before showdown', async () => {
    const deck = riggedDeck(
      [['2C', '7D'], ['KS', 'KD'], ['AH', 'AD']],
      ['QS', '8C', '4D', 'JH', '3S']
    );
    const h = makeHarness({ decks: [deck] });
    await setupTable(h, 3);
    await h.send('a', { type: 'admin:startHand' });
    await h.act('a', 'call');
    await h.act('b', 'call');
    await h.act('c', 'check');
    await h.act('b', 'check');
    await h.act('c', 'check');
    await h.act('a', 'check'); // turn dealt

    const hole: Record<string, CardCode[]> = { a: ['AH', 'AD'], b: ['2C', '7D'], c: ['KS', 'KD'] };
    for (const conn of ['a', 'b', 'c', 'spec']) {
      const raw = JSON.stringify(h.messages(conn));
      expect(raw).not.toMatch(/"deck"|serverHoleCards|passwordHash/);
      for (const [owner, cards] of Object.entries(hole)) {
        if (owner === conn) continue;
        for (const card of cards) expect(raw).not.toContain(`"${card}"`);
      }
      const s = h.state(conn);
      for (const seat of s.seats) {
        if (!seat) continue;
        expect(seat.hasCards).toBe(true);
        const mine = conn !== 'spec' && seat.seatIndex === { a: 0, b: 1, c: 2 }[conn];
        expect(seat.holeCards === null).toBe(!mine);
      }
    }
    // The server itself still holds the deck.
    expect(h.table.debugServerState().deck.length).toBeGreaterThan(0);
  });

  it('opens a show-one/show-both/muck window after a win without showdown', async () => {
    // Heads-up, button seat 0 -> deal order seat1 (Ben), seat0 (Anna)
    const deck = riggedDeck([['QC', 'JC'], ['9S', '9D']], ['2C', '7D', '4H', '3S', '5D']);
    const h = makeHarness({ decks: [deck] });
    const ids = await setupTable(h, 2);
    await h.send('a', { type: 'admin:startHand' });
    const handId = h.state('a').handId;
    await h.send('a', { type: 'game:showCards', handId, mode: 'both' });
    expect(h.lastError('a')).toBe('SHOW_NOT_ALLOWED'); // not during the hand
    await h.act('a', 'fold'); // Anna (SB/button) folds -> Ben wins without showdown

    let s = h.state('a');
    expect(s.street).toBe('preflop');
    expect(s.seats[1]?.holeCards).toBeNull();
    expect(s.lastHandLog?.winners).toEqual([{ playerId: ids.b, name: 'Ben', amount: 30 }]);

    await h.send('b', { type: 'game:showCards', handId, mode: 'one', cardIndex: 1 });
    s = h.state('a');
    expect(s.seats[1]?.holeCards).toEqual(['', 'JC']);
    expect(s.seats[1]?.shownCardIndices).toEqual([1]);

    await h.tick(3999);
    expect(h.state('a').handId).toBe(handId);
    await h.tick(1);
    s = h.state('a');
    expect(s.handId).not.toBe(handId); // next hand dealt after the 4s window
    expect(s.seats[1]?.shownCardIndices).toBeUndefined();
    expect(s.seats[1]?.holeCards).toBeNull();
  });
});

describe('PokerTable — timer, disconnect & reconnect', () => {
  it('auto-folds facing a bet and auto-checks when checking is possible after the turn timer', async () => {
    const h = makeHarness();
    await setupTable(h, 3, { ...CREATE, timer: '10' });
    await h.send('a', { type: 'admin:startHand' });
    await h.tick(9_999);
    expect(h.state('spec').activeSeatIndex).toBe(0);
    await h.tick(1);
    let s = h.state('spec');
    expect(s.seats[0]?.status).toBe('folded');
    expect(s.seats[0]?.lastActionLabel).toBe('Fold (Zeit)');
    expect(s.activeSeatIndex).toBe(1);
    await h.act('b', 'call');
    await h.tick(10_000); // BB can check -> auto-check closes the round
    s = h.state('spec');
    expect(s.street).toBe('flop');
    expect(s.lastHandLog).toBeNull();
    const actions = h.table.debugServerState().seats[2]?.lastActionLabel;
    expect(actions).toBeUndefined(); // labels reset on the new street
  });

  it('keeps a disconnected player seated and lets them resume the running hand with playerId + seatToken', async () => {
    const deck = riggedDeck([['9S', '9D'], ['QC', 'JC']], ['2C', '7D', '4H', '3S', '5D']);
    const h = makeHarness({ decks: [deck] });
    const ids = await setupTable(h, 2);
    const authA = h.auth('a');
    await h.send('a', { type: 'admin:startHand' });
    await h.disconnect('a');

    let s = h.state('b');
    expect(s.seats[0]?.isConnected).toBe(false);
    expect(s.seats[0]?.status).toBe('active'); // still in the hand
    expect(s.activeSeatIndex).toBe(0);

    // Wrong token: no hijack.
    await h.connect('evil', { pid: ids.a, token: 'nope' });
    expect(h.lastError('evil')).toBe('INVALID_SEAT_TOKEN');
    expect(h.state('evil').seats[0]?.holeCards).toBeNull();
    await h.join('evil', 0, 'Evil', { playerId: ids.a, seatToken: 'nope' });
    expect(h.lastError('evil')).toBe('SEAT_TAKEN');

    // Real reconnect via query params (what PartySocket does on reconnect).
    await h.connect('a2', { pid: authA.playerId, token: authA.seatToken });
    expect(h.auth('a2')).toEqual(authA);
    s = h.state('a2');
    expect(s.seats[0]?.holeCards).toEqual(['QC', 'JC']);
    expect(s.seats[0]?.isConnected).toBe(true);
    // The UI additionally re-sends seat:join with its stored token on open: must be idempotent.
    await h.join('a2', 0, 'Anna', { playerId: authA.playerId, seatToken: authA.seatToken });
    expect(h.errors('a2')).toEqual([]);
    await h.act('a2', 'call');
    expect(h.state('b').activeSeatIndex).toBe(1);
  });

  it('marks a player who disconnects between hands as away and skips them when dealing', async () => {
    const h = makeHarness();
    await setupTable(h, 3);
    await h.disconnect('c');
    expect(h.state('a').seats[2]?.status).toBe('away');
    await h.send('a', { type: 'admin:startHand' });
    const s = h.state('a');
    expect(s.street).toBe('preflop');
    expect(s.seats[2]?.hasCards).toBe(false);
    expect([s.dealerSeatIndex, s.sbSeatIndex, s.bbSeatIndex]).toEqual([0, 0, 1]); // heads-up between a & b
  });
});

describe('PokerTable — emojis, admin & economy hooks', () => {
  it('rate-limits emojis to 1 per 1.5 s per player and broadcasts to everyone', async () => {
    const h = makeHarness();
    const ids = await setupTable(h, 2);
    await h.send('b', { type: 'emoji:send', emojiId: 'fire' });
    const evt = h.messages('spec').find((m) => m.type === 'emoji:broadcast');
    expect(evt).toEqual({ type: 'emoji:broadcast', seatIndex: 1, playerId: ids.b, emojiId: 'fire', ts: Date.now() });
    await h.send('b', { type: 'emoji:send', emojiId: 'laugh' });
    expect(h.lastError('b')).toBe('RATE_LIMITED');
    await h.send('a', { type: 'emoji:send', emojiId: 'laugh' }); // other players unaffected
    expect(h.errors('a')).toEqual([]);
    await h.tick(1500);
    await h.send('b', { type: 'emoji:send', emojiId: 'laugh' });
    expect(h.messages('spec').filter((m) => m.type === 'emoji:broadcast')).toHaveLength(3);
    await h.send('b', { type: 'emoji:send', emojiId: '<script>' });
    expect(h.lastError('b')).toBe('UNKNOWN_EMOJI');
    await h.send('spec', { type: 'emoji:send', emojiId: 'fire' });
    expect(h.lastError('spec')).toBe('NOT_SEATED');
  });

  it('calls onPlayerBuyIn / calculateRake / onHandCompleted / onPlayerCashOut with correct data', async () => {
    const h = makeHarness();
    const ids = await setupTable(h, 2);
    expect(h.economy.onPlayerBuyIn).toHaveBeenCalledTimes(2);
    expect(h.economy.onPlayerBuyIn).toHaveBeenCalledWith({ playerId: ids.a, roomCode: 'CLUB-TEST', requestedAmount: 2000, tierId: undefined });

    await h.send('a', { type: 'admin:startHand' });
    await h.act('a', 'fold');
    expect(h.economy.calculateRake).toHaveBeenCalledWith({ potTotal: 30, bigBlind: 20, sawFlop: false, tierId: undefined });
    expect(h.economy.onHandCompleted).toHaveBeenCalledTimes(1);
    const rec = h.records[0];
    expect(rec).toMatchObject({
      roomCode: 'CLUB-TEST', mode: 'casual', smallBlind: 10, bigBlind: 20, playerCount: 2,
      sawFlop: false, reachedShowdown: false, potTotal: 30, rakeCollected: 0, board: [],
      winners: [{ playerId: ids.b, amount: 30 }],
    });
    expect(rec.actions).toEqual([
      expect.objectContaining({ seq: 1, street: 'preflop', seatIndex: 0, playerId: ids.a, action: 'fold', amount: 0, potBefore: 30, isAllIn: false }),
    ]);

    await h.send('b', { type: 'game:requestRebuy', amount: 500 });
    await h.send('a', { type: 'admin:approveRebuy', playerId: ids.b, approved: true });
    expect(h.economy.onPlayerBuyIn).toHaveBeenLastCalledWith(expect.objectContaining({ playerId: ids.b, requestedAmount: 500 }));
    await h.send('b', { type: 'seat:leave' });
    expect(h.economy.onPlayerCashOut).toHaveBeenCalledWith({ playerId: ids.b, roomCode: 'CLUB-TEST', remainingStack: 2510, tierId: undefined });
    const s = h.state('a');
    expect(s.seats[1]).toBeNull();
    expect(s.ledger.find((l) => l.playerId === ids.b)).toMatchObject({ totalBuyIn: 2500, rebuyCount: 1, currentStack: 2510, netProfit: 10 });
  });

  it('host tools: pause freezes the hand, blind changes apply next hand, force sit-out and kick', async () => {
    const h = makeHarness();
    const ids = await setupTable(h, 3, { ...CREATE, timer: '10' });
    await h.send('a', { type: 'admin:startHand' });

    await h.send('a', { type: 'admin:pause', paused: true });
    expect(h.state('spec').turnDeadlineTs).toBeNull();
    await h.act('a', 'call');
    expect(h.lastError('a')).toBe('PAUSED');
    await h.tick(60_000); // frozen: no auto-fold
    expect(h.state('spec').seats[0]?.status).toBe('active');
    await h.send('a', { type: 'admin:pause', paused: false });
    expect(h.state('spec').turnDeadlineTs).toBe(Date.now() + 10_000);

    await h.send('a', { type: 'admin:updateBlinds', smallBlind: 25, bigBlind: 50 });
    expect(h.state('spec').config.bigBlind).toBe(20); // not mid-hand

    await h.send('a', { type: 'admin:forceSitOut', playerId: ids.c }); // Cleo folds when her turn comes
    await h.act('a', 'call');
    await h.act('b', 'call');
    let s = h.state('spec');
    expect(s.seats[2]?.status).toBe('folded');
    expect(s.street).toBe('flop');

    await h.send('a', { type: 'admin:kick', playerId: ids.b });
    expect(h.lastError('b')).toBe('KICKED');
    s = h.state('spec');
    expect(s.seats[1]).toBeNull();
    expect(s.lastHandLog?.winners[0]).toMatchObject({ playerId: ids.a, amount: 60 });
    expect(h.economy.onPlayerCashOut).toHaveBeenCalledWith(expect.objectContaining({ playerId: ids.b, remainingStack: 1980 }));
    // Kicked token is dead.
    await h.connect('b2', { pid: ids.b, token: h.auth('b').seatToken });
    expect(h.lastError('b2')).toBe('SESSION_EXPIRED');

    await h.tick(4000); // show window ends; only Anna is ready (Cleo sat out) -> waiting
    s = h.state('spec');
    expect(s.street).toBe('waiting');
    expect(s.config.bigBlind).toBe(50);
    expect(s.seats[2]?.status).toBe('sitting_out');
    await h.send('c', { type: 'seat:sitOut', sittingOut: false });
    await h.tick(2500); // auto-deal once two players are ready again
    s = h.state('spec');
    expect(s.street).toBe('preflop');
    expect(s.currentHighBet).toBe(50);
  });

  it('a player leaving mid-hand is folded and the hand continues', async () => {
    const h = makeHarness();
    const ids = await setupTable(h, 3);
    await h.send('a', { type: 'admin:startHand' });
    await h.send('c', { type: 'seat:leave' }); // BB leaves out of turn
    let s = h.state('spec');
    expect(s.seats[2]).toBeNull();
    expect(s.activeSeatIndex).toBe(0);
    expect(s.potTotal).toBe(30); // Cleo's blind stays in the pot
    await h.act('a', 'call');
    await h.act('b', 'call');
    s = h.state('spec');
    expect(s.street).toBe('flop');
    expect(s.sidePots).toEqual([{ amount: 60, eligiblePlayerIds: [ids.a, ids.b] }]);
    expect(h.economy.onPlayerCashOut).toHaveBeenCalledWith(expect.objectContaining({ playerId: ids.c, remainingStack: 1980 }));

    // Host leaves -> folded out of turn, Ben wins and inherits the host role.
    await h.send('a', { type: 'seat:leave' });
    s = h.state('spec');
    expect(s.seats[1]?.isHost).toBe(true);
    expect(s.lastHandLog?.winners).toEqual([{ playerId: ids.b, name: 'Ben', amount: 60 }]);
    await h.send('b', { type: 'admin:pause', paused: true });
    expect(h.errors('b')).toEqual([]);
    expect(h.state('spec').isPaused).toBe(true);
  });
});
