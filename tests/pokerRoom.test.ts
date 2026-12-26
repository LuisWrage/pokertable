import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PokerTable } from '../party/pokerTable';
import { CLOSE_CODES, LIMITS, type TableTimings } from '../party/table/options';
import { parseClientMessage } from '../party/clientMessages';
import { createCasualEconomyAdapter } from '../shared/engine/economyHooks';
import { createShuffledDeck } from '../shared/engine/pokerEngine';
import type { CompletedHandRecord, EconomyAdapter } from '../shared/types/economy';
import type {
  CardCode,
  ClientMessage,
  PlayerActionType,
  PublicTableState,
  ServerMessage,
} from '../shared/types/protocol';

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
  const closes: Array<{ conn: string; code: number }> = [];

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
      close(connId, code) {
        closes.push({ conn: connId, code });
      },
    },
  });

  const h = {
    table,
    economy,
    records,
    inbox,
    closes,
    async connect(conn: string, params: Record<string, string> = {}) {
      await table.connect(conn, params);
    },
    async disconnect(conn: string) {
      await table.disconnect(conn);
    },
    async send(conn: string, msg: ClientMessage) {
      await table.handleRaw(conn, JSON.stringify(msg));
    },
    syncCount(conn: string): number {
      return h.messages(conn).filter((m) => m.type === 'state:sync').length;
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
    await h.connect('x', { sb: '500', bb: '1000', pw: 'pizza' });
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

  it('asks the small blind nothing when the big blind is all-in for less than the small blind', async () => {
    const h = makeHarness({ decks: [riggedDeck([['AS', 'AH'], ['KS', 'KH']], ['2C', '7D', '9H', '3S', '5D'])] });
    await setupTable(h, 2);
    h.table.debugServerState().seats[1]!.stack = 4; // 10/20: less than the small blind
    await h.send('a', { type: 'admin:startHand' });
    let s = h.state('spec');
    expect(s.activeSeatIndex).toBeNull();
    expect(s.uncalledReturn).toMatchObject({ seatIndex: 0, amount: 6 });
    await h.tick(3600);
    s = h.state('spec');
    expect(s.street).toBe('showdown');
    expect(s.lastHandLog?.winners.map((w) => [w.name, w.amount])).toEqual([['Ben', 8]]);
  });

  it('tells the clients when the seat on the clock may not raise', async () => {
    const h = makeHarness();
    await setupTable(h, 3);
    h.table.debugServerState().seats[2]!.stack = 90;
    await h.send('a', { type: 'admin:startHand' });
    expect(h.state('spec').raiseAllowed).toBe(true);
    await h.act('a', 'raise', 60);
    await h.act('b', 'call');
    await h.act('c', 'allin'); // 90 is less than a full raise over 60
    expect(h.state('spec')).toMatchObject({ activeSeatIndex: 0, raiseAllowed: false });
    await h.act('a', 'call');
    await h.act('b', 'call');
    expect(h.state('spec')).toMatchObject({ street: 'flop', activeSeatIndex: 1, raiseAllowed: true });
    await h.act('b', 'allin');
    // Everybody else is all-in: there is nobody left to raise.
    expect(h.state('spec')).toMatchObject({ activeSeatIndex: 0, raiseAllowed: false });
  });

  it('returns an unmatched overbet without marking the losing shover as a winner', async () => {
    const deck = riggedDeck([['AS', 'AH'], ['KS', 'KH']], ['2C', '7D', '9H', '3S', '5D']);
    const h = makeHarness({ decks: [deck] });
    const ids = await setupTable(h, 2, { ...CREATE, stack: '1000' });
    await h.send('a', { type: 'game:requestRebuy', amount: 3000 });
    await h.send('a', { type: 'admin:approveRebuy', playerId: ids.a, approved: true });
    await h.send('a', { type: 'admin:startHand' });
    await h.act('a', 'allin');
    await h.act('b', 'call');
    await h.tick(3600);
    for (const viewer of ['a', 'b', 'spec']) {
      const s = h.state(viewer);
      expect(s.seats.slice(0, 2).map((x) => x?.stack)).toEqual([3000, 2000]);
      expect(s.lastHandLog?.uncalledReturn).toEqual({ playerId: ids.a, amount: 3000 });
      expect(s.lastHandLog?.winnerNet).toEqual({ [ids.b]: 1000 });
      expect(s.lastHandLog?.winners.map((w) => [w.playerId, w.amount])).toEqual([[ids.b, 2000]]);
      expect(s.lastHandLog?.revealedHands?.filter((x) => x.isWinner).map((x) => x.playerId)).toEqual([ids.b]);
    }
  });

  it('separates the excess even if the biggest stack wins the contested pot', async () => {
    const deck = riggedDeck([['KS', 'KH'], ['AS', 'AH']], ['2C', '7D', '9H', '3S', '5D']);
    const h = makeHarness({ decks: [deck] });
    const ids = await setupTable(h, 2, { ...CREATE, stack: '1000' });
    await h.send('a', { type: 'game:requestRebuy', amount: 3000 });
    await h.send('a', { type: 'admin:approveRebuy', playerId: ids.a, approved: true });
    await h.send('a', { type: 'admin:startHand' });
    await h.act('a', 'allin');
    await h.act('b', 'call');
    await h.tick(3600);
    const s = h.state('spec');
    expect(s.seats[0]?.stack).toBe(5000);
    expect(s.lastHandLog?.winnerNet).toEqual({ [ids.a]: 1000 });
    expect(h.records[0]).toMatchObject({
      potTotal: 2000, uncalledReturn: { playerId: ids.a, amount: 3000 },
      winners: [{ playerId: ids.a, amount: 2000 }],
    });
  });

  it('hands the uncalled top back when betting closes: pot 2000, no side pot, once', async () => {
    const deck = riggedDeck([['AS', 'AH'], ['KS', 'KH']], ['2C', '7D', '9H', '3S', '5D']);
    const h = makeHarness({ decks: [deck] });
    const ids = await setupTable(h, 2, { ...CREATE, stack: '1000' });
    await h.send('a', { type: 'game:requestRebuy', amount: 3000 });
    await h.send('a', { type: 'admin:approveRebuy', playerId: ids.a, approved: true });
    await h.send('a', { type: 'admin:startHand' });
    const before = h.state('spec').seats.slice(0, 2).reduce((n, x) => n + (x?.stack ?? 0) + (x?.currentBet ?? 0), 0);
    await h.act('a', 'allin');
    await h.act('b', 'call');
    for (const viewer of ['a', 'b', 'spec']) {
      const s = h.state(viewer);
      expect(s.activeSeatIndex).toBeNull();
      expect(s.potTotal).toBe(2000);
      expect(s.sidePots).toEqual([{ amount: 2000, eligiblePlayerIds: expect.arrayContaining([ids.a, ids.b]) }]);
      expect(s.seats[0]?.stack).toBe(3000);
      expect(s.seats[0]?.totalCommitted).toBe(1000);
      expect(s.uncalledReturn).toEqual({ handId: s.handId, playerId: ids.a, seatIndex: 0, amount: 3000 });
    }
    await h.tick(3600);
    const s = h.state('spec');
    // Chip conservation: nothing credited twice.
    expect(s.seats.slice(0, 2).reduce((n, x) => n + (x?.stack ?? 0), 0)).toBe(before);
    expect(s.seats.slice(0, 2).map((x) => x?.stack)).toEqual([3000, 2000]);
    expect(s.lastHandLog?.winners.map((w) => [w.playerId, w.amount])).toEqual([[ids.b, 2000]]);
    expect(s.lastHandLog?.winnerNet).toEqual({ [ids.b]: 1000 });
  });

  it('returns only the top above the second-biggest of three unequal all-ins (real side pot stays a prize)', async () => {
    // Anna 1000, Ben 2000, Cleo 5000 (deal order b, c, a). Cleo has the worst hand; Ben wins main + side.
    const deck = riggedDeck([['AS', 'AH'], ['6S', '6H'], ['KS', 'KH']], ['2C', '7D', '9H', '3S', '5D']);
    const h = makeHarness({ decks: [deck] });
    const ids = await setupTable(h, 3, { ...CREATE, stack: '1000' });
    await h.send('b', { type: 'game:requestRebuy', amount: 1000 });
    await h.send('c', { type: 'game:requestRebuy', amount: 4000 });
    await h.send('a', { type: 'admin:approveRebuy', playerId: ids.b, approved: true });
    await h.send('a', { type: 'admin:approveRebuy', playerId: ids.c, approved: true });
    await h.send('a', { type: 'admin:startHand' });
    await h.act('a', 'allin');
    await h.act('b', 'allin');
    await h.act('c', 'allin');
    let s = h.state('spec');
    expect(s.uncalledReturn).toMatchObject({ playerId: ids.c, amount: 3000 });
    expect(s.potTotal).toBe(5000);
    expect(s.sidePots.map((p) => p.amount)).toEqual([3000, 2000]);
    await h.tick(3600);
    s = h.state('spec');
    expect(s.seats.slice(0, 3).map((x) => x?.stack)).toEqual([0, 5000, 3000]);
    expect(s.lastHandLog?.winners.map((w) => [w.playerId, w.amount])).toEqual([[ids.b, 5000]]);
    expect(s.lastHandLog?.revealedHands?.filter((x) => x.isWinner).map((x) => x.playerId)).toEqual([ids.b]);
  });

  it('counts a folded contribution for the return level and keeps its dead money as a prize', async () => {
    // Anna 1000 all-in, Ben calls 1000, Cleo raises to 3000, Ben folds: Cleo gets 2000 back, Anna wins 3000.
    const deck = riggedDeck([['KS', 'KH'], ['QS', 'QH'], ['AS', 'AH']], ['2C', '7D', '9H', '3S', '5D']);
    const h = makeHarness({ decks: [deck] });
    const ids = await setupTable(h, 3, { ...CREATE, stack: '1000' });
    await h.send('b', { type: 'game:requestRebuy', amount: 3000 });
    await h.send('c', { type: 'game:requestRebuy', amount: 5000 });
    await h.send('a', { type: 'admin:approveRebuy', playerId: ids.b, approved: true });
    await h.send('a', { type: 'admin:approveRebuy', playerId: ids.c, approved: true });
    await h.send('a', { type: 'admin:startHand' });
    await h.act('a', 'allin');
    await h.act('b', 'call');
    await h.act('c', 'raise', 3000);
    await h.act('b', 'fold');
    let s = h.state('spec');
    expect(s.uncalledReturn).toMatchObject({ playerId: ids.c, amount: 2000 });
    expect(s.potTotal).toBe(3000);
    await h.tick(5000);
    s = h.state('spec');
    expect(s.seats.slice(0, 3).map((x) => x?.stack)).toEqual([3000, 3000, 5000]);
    expect(s.lastHandLog?.winners.map((w) => [w.playerId, w.amount])).toEqual([[ids.a, 3000]]);
    expect(h.records[0]).toMatchObject({ potTotal: 3000, uncalledReturn: { playerId: ids.c, amount: 2000 } });
  });

  it('splits the contested pot after the return without crediting the return twice', async () => {
    const deck = riggedDeck([['AS', 'KH'], ['AD', 'KC']], ['2C', '7D', '9H', '3S', '5D']);
    const h = makeHarness({ decks: [deck] });
    const ids = await setupTable(h, 2, { ...CREATE, stack: '1000' });
    await h.send('a', { type: 'game:requestRebuy', amount: 3000 });
    await h.send('a', { type: 'admin:approveRebuy', playerId: ids.a, approved: true });
    await h.send('a', { type: 'admin:startHand' });
    await h.act('a', 'allin');
    await h.act('b', 'call');
    await h.tick(3600);
    const s = h.state('spec');
    expect(s.seats.slice(0, 2).map((x) => x?.stack)).toEqual([4000, 1000]);
    expect(s.lastHandLog?.winners.map((w) => w.amount)).toEqual([1000, 1000]);
    expect(s.lastHandLog?.winnerNet).toEqual({ [ids.a]: 0, [ids.b]: 0 });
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

  it('closes the show window the moment the next hand is dealt and rejects a stale show click from the old hand', async () => {
    const deck1 = riggedDeck([['QC', 'JC'], ['9S', '9D']], ['2C', '7D', '4H', '3S', '5D']);
    const deck2 = riggedDeck([['AS', 'KS'], ['8H', '8C']], ['2D', '3D', '4D', '6C', '7C']);
    const h = makeHarness({ decks: [deck1, deck2] });
    const ids = await setupTable(h, 2);
    await h.send('a', { type: 'admin:startHand' });
    const oldHand = h.state('a').handId;
    expect(h.state('a').showWindowHandId).toBeNull(); // no window while the hand is played
    await h.act('a', 'fold'); // Ben wins without showdown

    let s = h.state('b');
    expect(s.showWindowHandId).toBe(oldHand);
    expect(s.lastHandLog?.winners[0]?.playerId).toBe(ids.b);

    await h.tick(4000); // window over: next hand dealt
    s = h.state('b');
    const newHand = s.handId;
    expect(newHand).not.toBe(oldHand);
    expect(s.street).toBe('preflop');
    expect(s.showWindowHandId).toBeNull(); // permission gone in the very first state of the new hand
    expect(s.lastHandLog?.handId).toBe(oldHand); // ledger summary stays, but grants nothing
    expect(s.seats[1]?.shownCardIndices).toBeUndefined();

    // Late click from the old menu (old handId) and a forged one with the new handId during preflop.
    await h.send('b', { type: 'game:showCards', handId: oldHand, mode: 'both' });
    expect(h.lastError('b')).toBe('SHOW_NOT_ALLOWED');
    await h.send('b', { type: 'game:showCards', handId: newHand, mode: 'one', cardIndex: 0 });
    expect(h.lastError('b')).toBe('SHOW_NOT_ALLOWED');

    for (const viewer of ['a', 'spec']) {
      const seat = h.state(viewer).seats[1];
      expect(seat?.holeCards).toBeNull(); // none of Ben's new cards leaked
      expect(seat?.shownCardIndices).toBeUndefined();
      expect(seat?.revealSeq).toBeUndefined();
    }
    expect(JSON.stringify(h.messages('a'))).not.toMatch(/"8H"|"8C"/);
  });
});

describe('PokerTable — table show broadcast (revealSeq)', () => {
  it('bumps revealSeq once per newly shown card set and sends it to every connection', async () => {
    const deck = riggedDeck([['QC', 'JC'], ['9S', '9D']], ['2C', '7D', '4H', '3S', '5D']);
    const h = makeHarness({ decks: [deck] });
    await setupTable(h, 2);
    await h.send('a', { type: 'admin:startHand' });
    const handId = h.state('a').handId;
    expect(h.state('a').seats[1]?.revealSeq).toBeUndefined();
    await h.act('a', 'fold'); // Ben wins without showdown

    await h.send('b', { type: 'game:showCards', handId, mode: 'one', cardIndex: 0 });
    expect(h.state('a').seats[1]?.revealSeq).toBe(1);
    expect(h.state('b').seats[1]?.revealSeq).toBe(1);
    expect(h.state('a').seats[1]?.holeCards).toEqual(['QC', '']);

    await h.send('b', { type: 'game:showCards', handId, mode: 'one', cardIndex: 0 }); // same card again: no new throw
    expect(h.state('a').seats[1]?.revealSeq).toBe(1);

    await h.send('b', { type: 'game:showCards', handId, mode: 'both' });
    expect(h.state('a').seats[1]?.revealSeq).toBe(2);
    expect(h.state('a').seats[1]?.holeCards).toEqual(['QC', 'JC']);

    await h.tick(4000); // next hand dealt: reset
    expect(h.state('a').seats[1]?.revealSeq).toBeUndefined();
  });
});

describe('PokerTable — timer, disconnect & reconnect', () => {
  it('turn timeout: auto-CHECK when nothing is to call, auto-FOLD when facing a bet (mid-street, labels kept)', async () => {
    const h = makeHarness();
    await setupTable(h, 3, { ...CREATE, timer: '10' });
    const connOf = ['a', 'b', 'c'];
    await h.send('a', { type: 'admin:startHand' });
    // Preflop: everyone calls / checks through to the flop.
    for (let i = 0; i < 6 && h.state('spec').street === 'preflop'; i++) {
      const s = h.state('spec');
      const seat = s.seats[s.activeSeatIndex!]!;
      await h.act(connOf[seat.seatIndex], seat.currentBet < s.currentHighBet ? 'call' : 'check');
    }
    let s = h.state('spec');
    expect(s.street).toBe('flop');
    expect(s.currentHighBet).toBe(0);

    // First to act on the flop lets the clock run out with nothing to call -> automatic check.
    const first = s.activeSeatIndex!;
    const stackBefore = s.seats[first]!.stack;
    await h.tick(9_999);
    expect(h.state('spec').activeSeatIndex).toBe(first);
    await h.tick(1);
    s = h.state('spec');
    expect(s.street).toBe('flop');
    expect(s.seats[first]?.status).toBe('active');
    expect(s.seats[first]?.lastActionLabel).toBe('Check (Zeit)');
    expect(s.seats[first]?.stack).toBe(stackBefore);
    expect(s.activeSeatIndex).not.toBe(first);

    // The next player bets, the third calls: the timed-out player now faces a bet.
    const second = s.activeSeatIndex!;
    await h.act(connOf[second], 'bet', 40);
    s = h.state('spec');
    const third = s.activeSeatIndex!;
    await h.act(connOf[third], 'call');
    s = h.state('spec');
    expect(s.activeSeatIndex).toBe(first);
    expect(s.seats[first]!.currentBet).toBeLessThan(s.currentHighBet);

    // Facing a bet the clock runs out -> automatic fold.
    await h.tick(10_000);
    s = h.state('spec');
    expect(s.seats[first]?.status).toBe('folded');
    expect(s.seats[first]?.lastActionLabel).toBe('Fold (Zeit)');
    expect(s.seats[first]?.stack).toBe(stackBefore);
    expect(s.street).toBe('turn');
  });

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

/* ----------------------------------------------------------------------------------------- */
/* QA / security regression tests                                                            */
/* ----------------------------------------------------------------------------------------- */

/** Heads-up hand where Anna (button/SB, seat 0) shoves 72o into Ben's aces and busts. */
async function bustAnna(h: Harness) {
  await h.send('a', { type: 'admin:startHand' });
  await h.act('a', 'allin');
  await h.act('b', 'call');
  await h.tick(3 * 1200); // runout -> showdown
  await h.tick(5000); // showdown hold -> table cleared, only Ben has chips
}
const BUST_DECK = () => riggedDeck([['AS', 'AH'], ['7D', '2C']], ['KC', '9H', '4S', 'JD', '3H']);

describe('Regression — rebuy approval cannot be bypassed by leave + rejoin', () => {
  it('a busted player re-sits with 0 chips and only gets chips through rebuy request + host approval', async () => {
    const h = makeHarness({ decks: [BUST_DECK()] });
    const ids = await setupTable(h, 2);
    const authA = h.auth('a');
    await bustAnna(h);
    expect(h.state('spec').seats[0]?.stack).toBe(0);
    expect(h.economy.onPlayerBuyIn).toHaveBeenCalledTimes(2);

    await h.send('a', { type: 'seat:leave' });
    expect(h.economy.onPlayerCashOut).toHaveBeenLastCalledWith(expect.objectContaining({ playerId: ids.a, remainingStack: 0 }));
    // Same socket, same stored identity -> back with 0, no buy-in.
    await h.join('a', 3, 'Anna', { playerId: authA.playerId, seatToken: authA.seatToken });
    let s = h.state('spec');
    expect(s.seats[3]).toMatchObject({ playerId: ids.a, stack: 0, status: 'sitting_out' });
    expect(h.lastError('a')).toBe('NO_CHIPS');
    expect(h.economy.onPlayerBuyIn).toHaveBeenCalledTimes(2);

    // Fresh browser (no token) under the same name (case-insensitive) -> same identity, still 0.
    await h.send('a', { type: 'seat:leave' });
    await h.disconnect('a');
    await h.connect('a2');
    await h.join('a2', 4, 'anna');
    expect(h.auth('a2').playerId).toBe(ids.a);
    expect(h.auth('a2').seatToken).not.toBe(authA.seatToken); // name-based reclaim rotates the token
    s = h.state('spec');
    expect(s.seats[4]).toMatchObject({ playerId: ids.a, stack: 0 });
    expect(h.economy.onPlayerBuyIn).toHaveBeenCalledTimes(2);
    expect(s.ledger.filter((l) => l.name.toLowerCase() === 'anna')).toHaveLength(1);

    // The only way back to chips: request + approval by the (new) host Ben.
    await h.send('a2', { type: 'game:requestRebuy', amount: 2000 });
    await h.send('b', { type: 'admin:approveRebuy', playerId: ids.a, approved: true });
    s = h.state('spec');
    expect(s.seats[4]).toMatchObject({ stack: 2000, status: 'active' });
    expect(s.ledger.find((l) => l.playerId === ids.a)).toMatchObject({ totalBuyIn: 4000, rebuyCount: 1, currentStack: 2000, netProfit: -2000 });
    expect(h.economy.onPlayerBuyIn).toHaveBeenCalledTimes(3);
  });

  it('a player who cashed out chips re-sits with exactly that stack (also after a kick); first joins get startingStack', async () => {
    const h = makeHarness();
    const ids = await setupTable(h, 2);
    await h.send('a', { type: 'admin:startHand' });
    await h.act('a', 'fold'); // Ben wins the blinds: 2010
    await h.send('b', { type: 'seat:leave' }); // during the show window: vacated at once
    expect(h.economy.onPlayerCashOut).toHaveBeenLastCalledWith(expect.objectContaining({ playerId: ids.b, remainingStack: 2010 }));
    await h.tick(4000);

    await h.join('b', 4, 'Ben');
    let s = h.state('spec');
    expect(s.seats[4]).toMatchObject({ playerId: ids.b, stack: 2010 });
    // Economy: the cashed-out chips go back on the table (buy-in of exactly 2010), ledger unchanged.
    expect(h.economy.onPlayerBuyIn).toHaveBeenLastCalledWith(expect.objectContaining({ playerId: ids.b, requestedAmount: 2010 }));
    expect(s.ledger.find((l) => l.playerId === ids.b)).toMatchObject({ totalBuyIn: 2000, currentStack: 2010, netProfit: 10 });

    // Kick + rejoin under the same name from a new socket: same stack, same ledger row.
    await h.send('a', { type: 'admin:kick', playerId: ids.b });
    await h.connect('b2');
    await h.join('b2', 5, 'Ben');
    s = h.state('spec');
    expect(s.seats[5]).toMatchObject({ playerId: ids.b, stack: 2010 });
    expect(s.ledger.filter((l) => l.name === 'Ben')).toHaveLength(1);

    // Name already seated -> rejected; brand-new players still get the starting stack.
    await h.connect('d');
    await h.join('d', 2, 'ben');
    expect(h.lastError('d')).toBe('NAME_TAKEN');
    await h.join('d', 2, 'Dora');
    expect(h.state('spec').seats[2]?.stack).toBe(2000);
    expect(h.state('spec').ledger.find((l) => l.name === 'Dora')).toMatchObject({ totalBuyIn: 2000 });
  });
});

describe('Regression — flood control', () => {
  it('token bucket: 40 burst, then dropped with one RATE_LIMITED notice; refills at 20/s; sustained abuse closes the socket', async () => {
    const h = makeHarness();
    await setupTable(h, 2);
    for (let i = 0; i < 45; i++) await h.send('spec', { type: 'seat:sitOut', sittingOut: true });
    expect(h.errors('spec').filter((c) => c === 'NOT_SEATED')).toHaveLength(LIMITS.msgBurst);
    expect(h.errors('spec').filter((c) => c === 'RATE_LIMITED')).toHaveLength(1);

    await h.tick(1000);
    for (let i = 0; i < 25; i++) await h.send('spec', { type: 'seat:sitOut', sittingOut: true });
    expect(h.errors('spec').filter((c) => c === 'NOT_SEATED')).toHaveLength(LIMITS.msgBurst + 20);
    expect(h.closes).toEqual([]);

    for (let i = 0; i < LIMITS.maxDroppedPerWindow + 5; i++) await h.send('spec', { type: 'seat:sitOut', sittingOut: true });
    expect(h.closes).toEqual([{ conn: 'spec', code: 1008 }]);
    // Other sockets are unaffected.
    await h.send('a', { type: 'emoji:send', emojiId: 'fire' });
    expect(h.errors('a')).toEqual([]);
  });

  it('caps the internal queue and the number of connections per room', async () => {
    const h = makeHarness();
    for (let i = 0; i < 7; i++) await h.connect(`f${i}`);
    const pending: Promise<void>[] = [];
    for (let i = 0; i < 7; i++) {
      for (let k = 0; k < LIMITS.msgBurst; k++) pending.push(h.table.handleRaw(`f${i}`, JSON.stringify({ type: 'seat:leave' })));
    }
    expect(h.table.debugStats().queuedMessages).toBe(LIMITS.maxQueuedMessages);
    await Promise.all(pending);
    const busy = [...h.inbox.keys()].flatMap((c) => h.errors(c)).filter((c) => c === 'SERVER_BUSY');
    expect(busy).toHaveLength(7 * LIMITS.msgBurst - LIMITS.maxQueuedMessages);
    expect(h.table.debugStats().queuedMessages).toBe(0);

    const h2 = makeHarness();
    await h2.connect('a', CREATE);
    await h2.join('a', 0, 'Anna');
    const authA = h2.auth('a');
    for (let i = 1; i < LIMITS.maxConnections; i++) await h2.connect(`s${i}`);
    await h2.connect('overflow');
    expect(h2.lastError('overflow')).toBe('ROOM_FULL');
    expect(h2.closes).toEqual([{ conn: 'overflow', code: 1013 }]);
    expect(h2.syncCount('overflow')).toBe(0);
    // A seated player reconnecting with a valid token is never locked out.
    await h2.connect('a-again', { pid: authA.playerId, token: authA.seatToken });
    expect(h2.auth('a-again').playerId).toBe(authA.playerId);
  });

  it('does not re-broadcast state for rejected or no-op messages', async () => {
    const h = makeHarness();
    await setupTable(h, 3);
    await h.send('a', { type: 'admin:startHand' });
    const before = h.syncCount('spec');
    await h.act('b', 'call'); // not Ben's turn
    await h.send('b', { type: 'admin:pause', paused: true }); // not host
    await h.send('a', { type: 'admin:pause', paused: false }); // already running: no-op
    await h.send('spec', { type: 'emoji:send', emojiId: 'fire' });
    await h.table.handleRaw('c', '{bad json');
    expect(h.syncCount('spec')).toBe(before);
    await h.act('a', 'call'); // real change -> exactly one sync per socket
    expect(h.syncCount('spec')).toBe(before + 1);
  });
});

describe('Regression — password gates viewing', () => {
  it('sends no state or emoji to unauthorized sockets; pw query param, seat:join password and seat token authorize', async () => {
    const h = makeHarness();
    await h.connect('a', { ...CREATE, pw: 'pizza' }); // creator socket is authorized
    await h.join('a', 0, 'Anna');
    const ids = { a: h.auth('a').playerId };

    await h.connect('nopw');
    expect(h.errors('nopw')).toEqual(['PASSWORD_REQUIRED']);
    await h.connect('badpw', { pw: 'salami' });
    expect(h.errors('badpw')).toEqual(['WRONG_PASSWORD']);
    await h.connect('good', { pw: 'pizza' });
    expect(h.state('good').seats[0]?.name).toBe('Anna');

    await h.send('a', { type: 'emoji:send', emojiId: 'fire' });
    await h.send('a', { type: 'seat:sitOut', sittingOut: true });
    expect(h.messages('good').some((m) => m.type === 'emoji:broadcast')).toBe(true);
    for (const c of ['nopw', 'badpw']) {
      expect(h.messages(c).filter((m) => m.type === 'state:sync' || m.type === 'emoji:broadcast')).toEqual([]);
    }
    // Everything but seat:join is ignored while unauthorized.
    const n = h.messages('nopw').length;
    await h.send('nopw', { type: 'emoji:send', emojiId: 'fire' });
    await h.send('nopw', { type: 'admin:startHand' });
    expect(h.messages('nopw')).toHaveLength(n);
    expect(JSON.stringify(h.messages('nopw'))).not.toContain(ids.a);

    // seat:join with the right password authorizes and seats.
    await h.join('nopw', 1, 'Ben', { password: 'pizza' });
    expect(h.state('nopw').seats[1]?.name).toBe('Ben');
    const authB = h.auth('nopw');

    // Reconnect with pid + token works without the password.
    await h.disconnect('nopw');
    await h.connect('b2', { pid: authB.playerId, token: authB.seatToken });
    expect(h.errors('b2')).toEqual([]);
    expect(h.state('b2').seats[1]?.isConnected).toBe(true);

    // Brute force: the socket is closed after LIMITS.maxWrongPasswords wrong guesses.
    for (let i = 0; i < LIMITS.maxWrongPasswords - 1; i++) await h.join('badpw', 2, 'X', { password: `guess${i}` });
    expect(h.closes).toEqual([{ conn: 'badpw', code: 1008 }]);

    // HTTP room info: flags and stakes only.
    expect(Object.keys(h.table.getRoomInfo()).sort()).toEqual(
      ['bigBlind', 'configured', 'handInProgress', 'hasPassword', 'host', 'maxSeats', 'mode', 'roomCode', 'seatsTaken', 'smallBlind', 'startingStack', 'tournament', 'turnTimerSec'].sort()
    );
  });

  it('counts wrong passwords for the whole room, so reconnecting does not buy new guesses', async () => {
    const h = makeHarness();
    await h.connect('a', { ...CREATE, pw: 'pizza' });
    await h.join('a', 0, 'Anna');
    const authA = h.auth('a');
    for (let i = 0; i < LIMITS.roomPasswordGuesses; i++) await h.connect(`g${i}`, { pw: `guess${i}` });
    // Now even the right one has to wait, otherwise a guesser would learn it. A seated player still gets back in.
    await h.connect('late', { pw: 'pizza' });
    expect(h.lastError('late')).toBe('PASSWORD_LOCKED');
    expect(h.syncCount('late')).toBe(0);
    await h.connect('a2', { pid: authA.playerId, token: authA.seatToken });
    expect(h.state('a2').seats[0]?.isConnected).toBe(true);
    await vi.advanceTimersByTimeAsync(LIMITS.passwordGuessRefillMs);
    await h.connect('later', { pw: 'pizza' });
    expect(h.syncCount('later')).toBe(1);
  });

  it('sockets waiting at the password make room for people who know it', async () => {
    const h = makeHarness();
    await h.connect('a', { ...CREATE, pw: 'pizza' });
    for (let i = 1; i < LIMITS.maxConnections; i++) await h.connect(`idle${i}`);
    await h.connect('b', { pw: 'pizza' });
    expect(h.syncCount('b')).toBe(1);
    expect(h.closes).toEqual([{ conn: 'idle1', code: CLOSE_CODES.madeRoom }]);
    expect(h.table.debugStats().connections).toBe(LIMITS.maxConnections);
  });

  it('sockets that connected before the room got its password lose their view', async () => {
    const h = makeHarness();
    await h.connect('early');
    expect(h.syncCount('early')).toBe(1);
    expect(await h.table.configure({ password: 'pizza' })).toBe(true);
    expect(h.lastError('early')).toBe('PASSWORD_REQUIRED');
    await h.connect('b', { pw: 'pizza' });
    await h.join('b', 0, 'Ben');
    expect(h.syncCount('early')).toBe(1);
  });
});

describe('Regression — bookkeeping, emoji cooldown, pause & all-in leave', () => {
  it('prunes departed players from the live player map and caps the departed memory', async () => {
    const h = makeHarness();
    await setupTable(h, 2);
    expect(h.table.debugStats()).toMatchObject({ players: 2, departed: 0 });
    await h.send('b', { type: 'seat:leave' });
    expect(h.table.debugStats()).toMatchObject({ players: 1, departed: 1 });
    await h.join('b', 1, 'Ben');
    expect(h.table.debugStats()).toMatchObject({ players: 2, departed: 0 });

    for (let i = 0; i < LIMITS.maxDepartedPlayers + 10; i++) {
      const c = `t${i}`;
      await h.connect(c);
      await h.join(c, 2, `Gast${i}`);
      await h.send(c, { type: 'seat:leave' });
      await h.disconnect(c);
    }
    const stats = h.table.debugStats();
    expect(stats.departed).toBe(LIMITS.maxDepartedPlayers);
    expect(stats.players).toBe(2);
    expect(h.state('spec').ledger).toHaveLength(LIMITS.maxDepartedPlayers + 2);
  });

  it('emoji cooldown survives leave / rejoin, even under a new identity on the same socket', async () => {
    const h = makeHarness();
    const ids = await setupTable(h, 2);
    await h.send('b', { type: 'emoji:send', emojiId: 'fire' });
    await h.send('b', { type: 'seat:leave' });
    await h.join('b', 1, 'Ben');
    await h.send('b', { type: 'emoji:send', emojiId: 'fire' });
    expect(h.lastError('b')).toBe('RATE_LIMITED');

    await h.send('a', { type: 'admin:kick', playerId: ids.b });
    await h.join('b', 1, 'Bob'); // kicked socket, new name -> brand-new identity
    expect(h.auth('b').playerId).not.toBe(ids.b);
    await h.send('b', { type: 'emoji:send', emojiId: 'fire' });
    expect(h.lastError('b')).toBe('RATE_LIMITED');
    await h.tick(1500);
    await h.send('b', { type: 'emoji:send', emojiId: 'fire' });
    expect(h.messages('spec').filter((m) => m.type === 'emoji:broadcast')).toHaveLength(2);
  });

  it('pause freezes the all-in runout and the showdown hold; resume continues with the remaining time', async () => {
    const h = makeHarness({ decks: [BUST_DECK()] });
    await setupTable(h, 2);
    await h.send('a', { type: 'admin:startHand' });
    await h.act('a', 'allin');
    await h.act('b', 'call');
    await h.tick(1200);
    expect(h.state('spec').board).toHaveLength(3);
    await h.tick(700);
    await h.send('a', { type: 'admin:pause', paused: true });
    await h.tick(60_000);
    expect(h.state('spec').board).toHaveLength(3);
    await h.send('a', { type: 'admin:pause', paused: false });
    await h.tick(499);
    expect(h.state('spec').board).toHaveLength(3);
    await h.tick(1);
    expect(h.state('spec').board).toHaveLength(4);
    await h.tick(1200);
    const handId = h.state('spec').handId;
    expect(h.state('spec').street).toBe('showdown');

    await h.tick(2000);
    await h.send('a', { type: 'admin:pause', paused: true });
    await h.tick(60_000);
    expect(h.state('spec').street).toBe('showdown');
    expect(h.state('spec').handId).toBe(handId);
    await h.send('a', { type: 'admin:pause', paused: false });
    await h.tick(2999);
    expect(h.state('spec').street).toBe('showdown');
    await h.tick(1);
    expect(h.state('spec').street).toBe('waiting'); // Anna busted -> no next hand
  });

  it('an all-in player who leaves is not folded: stays in to showdown and is cashed out after the hand', async () => {
    // Button seat 0 -> deal order seat1 (Ben), seat2 (Cleo), seat0 (Anna)
    const deck = riggedDeck([['7D', '2C'], ['KS', 'KD'], ['AS', 'AH']], ['QC', '9H', '4S', 'JD', '3H']);
    const h = makeHarness({ decks: [deck] });
    const ids = await setupTable(h, 3);
    await h.send('a', { type: 'admin:startHand' });
    await h.act('a', 'allin');
    await h.send('a', { type: 'seat:leave' });
    let s = h.state('spec');
    expect(s.seats[0]).toMatchObject({ playerId: ids.a, status: 'allin' });
    expect(h.economy.onPlayerCashOut).not.toHaveBeenCalled();

    await h.act('b', 'fold');
    await h.act('c', 'call'); // Cleo all-in too -> runout
    await h.tick(3 * 1200);
    s = h.state('spec');
    expect(s.street).toBe('showdown');
    expect(s.lastHandLog?.winners).toEqual([{ playerId: ids.a, name: 'Anna', amount: 4010, handName: 'One Pair' }]);
    expect(s.seats[0]?.stack).toBe(4010);
    expect(h.economy.onPlayerCashOut).not.toHaveBeenCalled();

    await h.tick(5000);
    s = h.state('spec');
    expect(s.seats[0]).toBeNull();
    expect(h.economy.onPlayerCashOut).toHaveBeenCalledWith(expect.objectContaining({ playerId: ids.a, remainingStack: 4010 }));
    expect(s.ledger.find((l) => l.playerId === ids.a)).toMatchObject({ currentStack: 4010, netProfit: 2010 });
    expect(s.seats[1]?.isHost).toBe(true); // host role passed on
    // Anna's old socket is now a spectator and may re-sit with her 4010.
    await h.join('a', 0, 'Anna');
    expect(h.state('spec').seats[0]).toMatchObject({ playerId: ids.a, stack: 4010 });
  });

  it('a kicked all-in player keeps the claim on the pot and leaves after the hand', async () => {
    const deck = riggedDeck([['AS', 'AH'], ['7D', '2C'], ['KS', 'KD']], ['QC', '9H', '4S', 'JD', '3H']);
    const h = makeHarness({ decks: [deck] });
    const ids = await setupTable(h, 3);
    await h.send('a', { type: 'admin:startHand' });
    await h.act('a', 'call');
    await h.act('b', 'allin');
    const token = h.auth('b').seatToken;
    await h.send('a', { type: 'admin:kick', playerId: ids.b });
    expect(h.lastError('b')).toBe('KICKED');
    expect(h.state('spec').seats[1]).toMatchObject({ playerId: ids.b, status: 'allin' });
    // The seat token is dead at once, although the hand is still running.
    await h.connect('b2', { pid: ids.b, token });
    expect(h.lastError('b2')).toBe('SESSION_EXPIRED');

    await h.act('c', 'fold');
    await h.act('a', 'call');
    await h.tick(5 * 1200);
    expect(h.state('spec').lastHandLog?.winners.map((w) => w.playerId)).toEqual([ids.b]);
    await h.tick(5000);
    expect(h.state('spec').seats[1]).toBeNull();
    expect(h.economy.onPlayerCashOut).toHaveBeenCalledWith(expect.objectContaining({ playerId: ids.b, remainingStack: 4020 }));
  });
});

/* ----------------------------------------------------------------------------------------- */
/* Tomate werfen (bad beat / painful fold)                                                    */
/* ----------------------------------------------------------------------------------------- */

describe('PokerTable — tomato throw', () => {
  const charges = (h: Harness, conn: string) =>
    h.messages(conn).flatMap((m) => (m.type === 'table:tomatoCharge' ? [m.charge] : []));
  const throws = (h: Harness, conn: string) =>
    h.messages(conn).flatMap((m) => (m.type === 'table:tomatoThrown' ? [m] : []));

  it('a painful preflop fold earns exactly one throw that is broadcast to everyone, then consumed', async () => {
    // Heads-up, deal order seat1 (Ben), seat0 (Anna). Anna folds pocket nines.
    const deck = riggedDeck([['QC', 'JC'], ['9S', '9D']], ['2C', '7D', '4H', '3S', '5D']);
    const h = makeHarness({ decks: [deck] });
    await setupTable(h, 2);
    await h.send('a', { type: 'admin:startHand' });
    const handId = h.state('a').handId;
    await h.act('a', 'fold');

    const earned = charges(h, 'a');
    expect(earned).toHaveLength(1);
    expect(earned[0]).toEqual({ handId, expiresAt: Date.now() + 15_000, remainingMs: 15_000 });
    expect(charges(h, 'b')).toHaveLength(0); // private to the folder
    expect(charges(h, 'spec')).toHaveLength(0);
    // Nothing about the folded cards leaks through the charge message.
    expect(JSON.stringify(h.messages('b'))).not.toContain('9S');

    await h.send('a', { type: 'table:throwTomato', targetSeatIndex: 1 });
    for (const conn of ['a', 'b', 'spec']) {
      const t = throws(h, conn);
      expect(t).toHaveLength(1);
      expect(t[0]).toMatchObject({ fromSeatIndex: 0, targetSeatIndex: 1, thrownAt: Date.now() });
      expect(typeof t[0].id).toBe('string');
    }
    expect(charges(h, 'a').at(-1)).toBeNull(); // consumed

    await h.send('a', { type: 'table:throwTomato', targetSeatIndex: 1 }); // no double throw
    expect(h.lastError('a')).toBe('NO_TOMATO');
    expect(throws(h, 'b')).toHaveLength(1);
  });

  it('the throw carries the thrower\'s equipped motif (Atelier); no motif means tomato', async () => {
    const deck = riggedDeck([['QC', 'JC'], ['9S', '9D']], ['2C', '7D', '4H', '3S', '5D']);
    const h = makeHarness({ decks: [deck] });
    await setupTable(h, 2);
    await h.send('a', { type: 'cosmetics:equip', loadout: { throw: 'snowball' } });
    await h.send('a', { type: 'admin:startHand' });
    await h.act('a', 'fold');
    await h.send('a', { type: 'table:throwTomato', targetSeatIndex: 1 });
    expect(throws(h, 'b')[0]).toMatchObject({ fromSeatIndex: 0, targetSeatIndex: 1, motif: 'snowball' });
  });

  it('rejects a throw without a charge (ordinary fold) and never broadcasts it', async () => {
    const deck = riggedDeck([['QC', 'JC'], ['7S', '2D']], ['2C', '7D', '4H', '3S', '5D']);
    const h = makeHarness({ decks: [deck] });
    await setupTable(h, 2);
    await h.send('a', { type: 'admin:startHand' });
    await h.act('a', 'fold'); // 7-2 offsuit: no tomato
    expect(charges(h, 'a')).toHaveLength(0);
    await h.send('a', { type: 'table:throwTomato', targetSeatIndex: 1 });
    expect(h.lastError('a')).toBe('NO_TOMATO');
    expect(throws(h, 'b')).toHaveLength(0);
  });

  it('rejects the own seat and empty / invalid seats and keeps the charge for a valid target', async () => {
    const deck = riggedDeck([['QC', 'JC'], ['AS', 'KD']], ['2C', '7D', '4H', '3S', '5D']);
    const h = makeHarness({ decks: [deck] });
    await setupTable(h, 2);
    await h.send('a', { type: 'admin:startHand' });
    await h.act('a', 'fold'); // AK
    expect(charges(h, 'a')).toHaveLength(1);

    await h.send('a', { type: 'table:throwTomato', targetSeatIndex: 0 });
    expect(h.lastError('a')).toBe('BAD_TOMATO_TARGET');
    await h.send('a', { type: 'table:throwTomato', targetSeatIndex: 4 });
    expect(h.lastError('a')).toBe('BAD_TOMATO_TARGET');
    await h.send('a', { type: 'table:throwTomato', targetSeatIndex: 99 });
    expect(h.lastError('a')).toBe('BAD_TOMATO_TARGET');
    expect(throws(h, 'spec')).toHaveLength(0);

    await h.send('a', { type: 'table:throwTomato', targetSeatIndex: 1 });
    expect(throws(h, 'spec')).toHaveLength(1);
    // Spectators can never throw.
    await h.send('spec', { type: 'table:throwTomato', targetSeatIndex: 1 });
    expect(h.lastError('spec')).toBe('NOT_SEATED');
  });

  it('a bad beat at showdown (all-in runout) earns the loser a tomato, not the winner', async () => {
    // Ben KK, Anna AA, board brings Ben a set.
    const deck = riggedDeck([['KC', 'KD'], ['AS', 'AD']], ['KH', '7D', '4H', '3S', '9C']);
    const h = makeHarness({ decks: [deck] });
    await setupTable(h, 2);
    await h.send('a', { type: 'admin:startHand' });
    const handId = h.state('a').handId;
    await h.act('a', 'allin');
    await h.act('b', 'call');
    await h.tick(10_000);
    expect(h.state('a').lastHandLog?.handId).toBe(handId);
    expect(h.state('a').lastHandLog?.winners[0]?.name).toBe('Ben');

    expect(charges(h, 'a')[0]).toMatchObject({ handId });
    expect(charges(h, 'b')).toHaveLength(0);
    await h.send('a', { type: 'table:throwTomato', targetSeatIndex: 1 });
    expect(throws(h, 'b')).toHaveLength(1);
  });

  it('a lost showdown with a weak hand earns nothing', async () => {
    const deck = riggedDeck([['KC', 'KD'], ['7S', '2D']], ['KH', '8D', '4H', '3S', '9C']);
    const h = makeHarness({ decks: [deck] });
    await setupTable(h, 2);
    await h.send('a', { type: 'admin:startHand' });
    await h.act('a', 'allin');
    await h.act('b', 'call');
    await h.tick(10_000);
    expect(charges(h, 'a')).toHaveLength(0);
    expect(charges(h, 'b')).toHaveLength(0);
  });

  it('the charge expires after 15 s', async () => {
    const deck = riggedDeck([['QC', 'JC'], ['9S', '9D']], ['2C', '7D', '4H', '3S', '5D']);
    const h = makeHarness({ decks: [deck], timings: { autoStartDelayMs: 60_000 } });
    await setupTable(h, 2);
    await h.send('a', { type: 'admin:startHand' });
    await h.act('a', 'fold');
    await h.tick(15_000);
    await h.send('a', { type: 'table:throwTomato', targetSeatIndex: 1 });
    expect(h.lastError('a')).toBe('NO_TOMATO');
    expect(throws(h, 'b')).toHaveLength(0);
  });

  it('the charge ends when the next hand ends, even inside the window', async () => {
    const d1 = riggedDeck([['QC', 'JC'], ['9S', '9D']], ['2C', '7D', '4H', '3S', '5D']);
    const d2 = riggedDeck([['QC', 'JC'], ['7S', '2D']], ['2C', '7D', '4H', '3S', '5D']);
    const h = makeHarness({ decks: [d1, d2], timings: { tomatoWindowMs: 120_000 } });
    await setupTable(h, 2);
    await h.send('a', { type: 'admin:startHand' });
    const first = h.state('a').handId;
    await h.act('a', 'fold'); // earns the tomato
    await h.tick(4000); // next hand dealt
    expect(h.state('a').handId).not.toBe(first);
    const seated = h.state('a').activeSeatIndex === 0 ? 'a' : 'b';
    await h.act(seated, 'fold'); // second hand ends
    expect(charges(h, 'a').at(-1)).toBeNull();
    await h.send('a', { type: 'table:throwTomato', targetSeatIndex: 1 });
    expect(h.lastError('a')).toBe('NO_TOMATO');
  });

  it('parses table:throwTomato strictly', () => {
    expect(parseClientMessage(JSON.stringify({ type: 'table:throwTomato', targetSeatIndex: 2 }))).toEqual({
      ok: true,
      msg: { type: 'table:throwTomato', targetSeatIndex: 2 },
    });
    expect(parseClientMessage(JSON.stringify({ type: 'table:throwTomato', targetSeatIndex: '2' })).ok).toBe(false);
    expect(parseClientMessage(JSON.stringify({ type: 'table:throwTomato' })).ok).toBe(false);
  });
});
