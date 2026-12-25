/** What a table reports to the season book, played with real hands at a public table and at a Competitive one. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PokerTable } from '../party/pokerTable';
import type { Meeting, SeasonBook, TableAccount } from '../party/table/options';
import type { SessionResult, Tally } from '../shared/challenges/seasonProgress';
import type { CardCode, PlayerActionType, PublicTableState, ServerMessage } from '../shared/types/protocol';

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-23T18:00:00Z')); });
afterEach(() => { vi.useRealTimers(); });

const PUBLIC = { sb: '5', bb: '10', stack: '1000', timer: '25', seats: '6', vis: 'public', inv: 'K7P2QX' };
const ALL = [...'SHDC'].flatMap((s) => [...'AKQJT98765432'].map((r) => `${r}${s}` as CardCode));
type Hole = [CardCode, CardCode];
interface Deal { [name: string]: Hole }
const account = (id: string, rp = 0, leaves: number[] = []): TableAccount => ({ id, rp, leaves, keepsakes: [] });

function bookOfTest() {
  const counted: Array<Tally & { account: string; id: string }> = [];
  const settled: Array<SessionResult & { account: string; id: string }> = [];
  const meetings: Array<{ account: string; id: string; met: readonly Meeting[] }> = [];
  const book: SeasonBook = {
    standing: async () => ({ rp: 0, leaves: [], keepsakes: [] }),
    count: async (a, id, tally) => {
      counted.push({ account: a, id, ...tally });
      return { rp: tally.lines.length, steps: tally.lines.map((name) => ({ name, count: 1, goal: 1, rp: 1 })) };
    },
    meet: async (a, id, met) => void meetings.push({ account: a, id, met }),
    settle: async (a, id, result) => void settled.push({ account: a, id, ...result }),
  };
  return { book, counted, settled, meetings };
}

function room(o: { roomCode?: string; deals?: Array<{ holes: Deal; board: CardCode[] }>; accounts?: boolean } = {}) {
  const inbox = new Map<string, ServerMessage[]>();
  const test = bookOfTest();
  const deals = [...(o.deals ?? [])];
  const table: PokerTable = new PokerTable({
    roomCode: o.roomCode ?? 'CLUB-TEST1',
    ...(o.accounts === false ? {} : { seasonBook: test.book }),
    // Chairs are drawn: the deck is put together when it is dealt, once everybody's place is known.
    deckFactory: () => {
      const state = table.debugServerState();
      const seated = state.seats.flatMap((s, i) => (s && s.stack > 0 ? [i] : []));
      const dealer = seated.find((i) => i > state.dealerSeatIndex) ?? seated[0];
      const order = [...seated.filter((i) => i > dealer), ...seated.filter((i) => i <= dealer)];
      const { holes, board } = deals.shift() ?? { holes: {}, board: [] };
      const free = ALL.filter((c) => !Object.values(holes).flat().includes(c) && !board.includes(c));
      const mine = order.map((i) => holes[state.seats[i]!.name] ?? [free.pop()!, free.pop()!]);
      const [f1, f2, f3, turn, river] = Array.from({ length: 5 }, (_, i) => board[i] ?? free.pop()!);
      return [...mine.map((h) => h[0]), ...mine.map((h) => h[1]), free.pop()!, f1, f2, f3, free.pop()!, turn, free.pop()!, river, ...free];
    },
    timings: { botArrivalMs: 10_000_000, autoStartDelayMs: 60, showWindowMs: 1000, showdownHoldMs: 1000, runoutStepMs: 20 },
    transport: { send(id, msg) { const l = inbox.get(id) ?? []; l.push(JSON.parse(JSON.stringify(msg))); inbox.set(id, l); } },
  });
  const of = <T extends ServerMessage['type']>(c: string, t: T) =>
    (inbox.get(c) ?? []).filter((m): m is Extract<ServerMessage, { type: T }> => m.type === t);
  const h = {
    ...test, table, of,
    state: (c: string): PublicTableState => of(c, 'state:sync').at(-1)!.state,
    id: (c: string) => of(c, 'session:auth').at(-1)?.playerId,
    errors: (c: string) => of(c, 'error').map((m) => m.code),
    send: (c: string, m: object) => table.handleRaw(c, JSON.stringify(m)),
    of_account: (id: string) => test.counted.filter((t) => t.account === id),
    /** Everybody at the table is called like the connection. */
    async seat(people: Record<string, TableAccount | 'unreachable' | null>, params: Record<string, string> = PUBLIC) {
      let first = true;
      for (const [name, who] of Object.entries(people)) {
        await table.connect(name, first ? params : {}, who);
        first = false;
      }
      for (const name of Object.keys(people)) await h.send(name, { type: 'seat:join', seatIndex: 0, name });
    },
    /** Plays one hand to its end; whoever has no plan checks or folds. */
    async hand(plan: Record<string, (street: string) => PlayerActionType | [PlayerActionType, number]> = {}) {
      const [any] = [...inbox.keys()];
      const before = h.state(any).handId;
      for (let i = 0; i < 400; i++) {
        const st = h.state(any);
        if (st.handId !== before && st.showWindowHandId === st.handId) return st;
        const name = st.activeSeatIndex === null ? null : st.seats[st.activeSeatIndex]!.name;
        if (name && inbox.has(name) && st.handId !== before) {
          const me = st.seats[st.activeSeatIndex!]!;
          const wish = plan[name]?.(st.street) ?? (me.currentBet >= st.currentHighBet ? 'check' : 'fold');
          const [action, amount] = Array.isArray(wish) ? wish : [wish, undefined];
          const refused = h.errors(name).length;
          await h.send(name, { type: 'game:action', handId: st.handId, actionSeq: st.actionSeq, action, ...(amount ? { amount } : {}) });
          if (h.errors(name).length > refused) throw new Error(`${name}: ${action} on ${st.street} was refused (${h.errors(name).at(-1)})`);
        }
        await vi.advanceTimersByTimeAsync(20);
      }
      throw new Error('the hand did not end');
    },
    async settle() { await vi.advanceTimersByTimeAsync(0); await table.idle(); },
  };
  return h;
}

const allin = () => 'allin' as const;
const FLUSH_BOARD: CardCode[] = ['2H', '9H', 'KH', '4S', '8D'];

describe('a public table', () => {
  it('counts a showdown for the winner only, with the hand, the pot and the last chips of the others', async () => {
    const h = room({ deals: [{ holes: { Ana: ['AH', '3H'], Ben: ['KS', 'KD'], Cem: ['QS', 'QD'] }, board: FLUSH_BOARD }] });
    await h.seat({ Ana: account('acc_a'), Ben: account('acc_b'), Cem: null });
    const { handId } = await h.hand({ Ana: allin, Ben: allin, Cem: allin });
    await h.settle();
    expect(h.counted).toHaveLength(1);
    expect(h.counted[0]).toMatchObject({ account: 'acc_a', hands: 1, id: `CLUB-TEST1:${handId}` });
    expect(h.counted[0].lines.sort()).toEqual(['flush', 'knockout', 'knockout']);
    expect(h.counted[0].tasks.sort()).toEqual(['ace', 'pot-100', 'pot-20', 'showdown', 'straight-or-flush', 'suited', 'trips-three', 'win-three']);
    // Only the winner hears about it.
    expect(h.of('Ana', 'challenge:steps')).toHaveLength(1);
    expect(h.of('Ana', 'challenge:steps')[0]).toMatchObject({ handId });
    expect([...h.of('Ben', 'challenge:steps'), ...h.of('Cem', 'challenge:steps')]).toEqual([]);
    h.table.dispose();
  });

  it('counts nothing for a split pot that brings nothing and for a hand that lies on the table', async () => {
    const royal: CardCode[] = ['AS', 'KS', 'QS', 'JS', 'TS'];
    const h = room({ deals: [{ holes: { Ana: ['2H', '7D'], Ben: ['3H', '4D'], Cem: ['5H', '6D'] }, board: royal }] });
    await h.seat({ Ana: account('acc_a'), Ben: account('acc_b'), Cem: account('acc_c') });
    await h.hand({ Ana: allin, Ben: allin, Cem: allin });
    await h.settle();
    expect(h.counted).toEqual([]);
    h.table.dispose();
  });

  it('counts the cards of a fold-win once both are shown, not before', async () => {
    const h = room({ deals: [{ holes: { Ana: ['7S', '2D'], Ben: ['AS', 'QD'], Cem: ['9C', '8C'] }, board: ['KH', 'TD', '4C', '5S', 'JH'] }] });
    await h.seat({ Ana: account('acc_a'), Ben: null, Cem: null });
    const limp = (name: string) => (street: string) => {
      const st = h.state(name);
      const me = st.seats[st.activeSeatIndex!]!;
      return me.currentBet < st.currentHighBet ? (street === 'river' ? 'fold' : 'call') : 'check';
    };
    const { handId } = await h.hand({ Ana: (s) => (s === 'river' ? ['bet', 30] : limp('Ana')(s)), Ben: limp('Ben'), Cem: limp('Cem') });
    await h.settle();
    expect(h.counted).toHaveLength(1);
    expect(h.counted[0]).toMatchObject({ lines: [], tasks: ['win-three'] });
    await h.send('Ana', { type: 'game:showCards', handId, mode: 'one', cardIndex: 0 });
    await h.settle();
    expect(h.counted).toHaveLength(1);
    await h.send('Ana', { type: 'game:showCards', handId, mode: 'both' });
    await h.send('Ana', { type: 'game:showCards', handId, mode: 'both' });
    await h.settle();
    expect(h.counted).toHaveLength(2);
    expect(h.counted[1]).toMatchObject({ id: `CLUB-TEST1:${handId}:cards`, hands: 0, lines: ['bluff'] });
    expect(h.counted[1].tasks.sort()).toEqual(['seven-two', 'shown-bluff', 'small-cards']);
    h.table.dispose();
  });

  it('counts three wins in a row and starts again after a loss', async () => {
    const h = room();
    await h.seat({ Ana: account('acc_a'), Ben: null, Cem: null });
    const raise = () => (h.state('Ana').currentHighBet > 10 ? 'call' : (['raise', 30] as [PlayerActionType, number]));
    for (let i = 0; i < 3; i++) await h.hand({ Ana: raise, Ben: () => 'fold', Cem: () => 'fold' });
    await h.settle();
    const lines = () => h.counted.flatMap((t) => t.lines);
    expect(lines()).toEqual(['streak']);
    expect(h.counted.map((t) => t.tasks.includes('two-in-a-row'))).toEqual([false, true, true]);
    await h.hand({ Ana: () => 'fold', Ben: raise });
    for (let i = 0; i < 2; i++) await h.hand({ Ana: raise, Ben: () => 'fold', Cem: () => 'fold' });
    await h.settle();
    expect(lines()).toEqual(['streak']);
    h.table.dispose();
  });

  it('sends hands without a win together, and the rest when the player gets up', async () => {
    const h = room();
    await h.seat({ Ana: account('acc_a'), Ben: null, Cem: null });
    const quiet = { Ana: () => 'fold' as const, Ben: () => (h.state('Ana').currentHighBet > 10 ? 'call' : ['raise', 30]) as PlayerActionType };
    let hands = 0;
    while (h.of_account('acc_a').length < 1 && hands < 12) { await h.hand(quiet); hands += 1; await h.settle(); }
    expect(hands).toBe(10);
    expect(h.counted).toEqual([expect.objectContaining({ hands: 10, lines: [], tasks: [] })]);
    await h.hand(quiet);
    await h.hand(quiet);
    await h.send('Ana', { type: 'seat:leave' });
    await h.settle();
    expect(h.counted[1]).toMatchObject({ hands: 2 });
    expect(new Set(h.counted.map((t) => t.id)).size).toBe(2);
    h.table.dispose();
  });

  it('adds the hands to the career, ten at a time, and knows afterwards whether a fold was good', async () => {
    // Ana lays down a pair of twos on the flop, Ben shows a flush against the kings of Cem.
    const deal = { holes: { Ana: ['2S', '7D'], Ben: ['AH', '3H'], Cem: ['KS', 'KD'] } as Deal, board: FLUSH_BOARD };
    const h = room({ deals: [deal] });
    await h.seat({ Ana: account('acc_a'), Ben: account('acc_b'), Cem: null });
    const call = (name: string) => () => {
      const st = h.state(name);
      return st.seats[st.activeSeatIndex!]!.currentBet < st.currentHighBet ? 'call' as const : 'check' as const;
    };
    const bet = (name: string) => (street: string) => (street === 'flop' && h.state(name).currentHighBet === 0 ? ['bet', 40] : call(name)()) as PlayerActionType;
    await h.hand({ Ana: (s) => (s === 'preflop' ? call('Ana')() : h.state('Ana').currentHighBet > 0 ? 'fold' : 'check'), Ben: bet('Ben'), Cem: bet('Cem') });
    await h.settle();
    // The win is booked at once, the career waits: a single hand would tell what Ana held.
    expect(h.of_account('acc_b')[0].career).toBeUndefined();
    expect(h.of_account('acc_a')).toEqual([]);
    await h.send('Ana', { type: 'seat:leave' });
    await h.send('Ben', { type: 'seat:leave' });
    await h.settle();
    expect(h.of_account('acc_a').at(-1)!.career).toMatchObject({ hands: 1, won: 0, played: 1, showdowns: 0, folds: 1, goodFolds: 1, best: null });
    expect(h.of_account('acc_b').at(-1)!.career).toMatchObject({ hands: 1, won: 1, showdowns: 1, showdownsWon: 1, folds: 0, best: { cards: ['AH', 'KH', '9H', '3H', '2H'] } });
    h.table.dispose();
  });

  it('counts nothing with two players, in a private round, for guests, or at a server without accounts', async () => {
    const holes: Deal = { Ana: ['AH', '3H'], Ben: ['KS', 'KD'], Cem: ['QS', 'QD'] };
    const plan = { Ana: allin, Ben: allin, Cem: allin };
    const two = room({ deals: [{ holes, board: FLUSH_BOARD }] });
    await two.seat({ Ana: account('acc_a'), Ben: account('acc_b') });
    await two.hand(plan);
    const guests = room({ deals: [{ holes, board: FLUSH_BOARD }] });
    await guests.seat({ Ana: null, Ben: account('acc_b'), Cem: null });
    await guests.hand(plan);
    const closed = room({ deals: [{ holes, board: FLUSH_BOARD }] });
    await closed.seat({ Ana: account('acc_a'), Ben: account('acc_b'), Cem: account('acc_c') }, { sb: '5', bb: '10', stack: '1000', timer: '25', seats: '6' });
    for (const [i, name] of ['Ben', 'Cem'].entries()) await closed.send(name, { type: 'seat:join', seatIndex: i + 1, name });
    const played = closed.hand(plan);
    await closed.send('Ana', { type: 'admin:startHand' });
    await played;
    const off = room({ accounts: false, deals: [{ holes, board: FLUSH_BOARD }] });
    await off.seat({ Ana: account('acc_a'), Ben: null, Cem: null });
    await off.hand(plan);
    for (const h of [two, guests, closed, off]) {
      await h.settle();
      expect(h.counted).toEqual([]);
      h.table.dispose();
    }
  });

  it('counts an account at one chair only, and keeps it while the account server is out of reach', async () => {
    const h = room();
    await h.seat({ Ana: account('acc_a'), Ben: account('acc_a'), Cem: null });
    const raise = () => (h.state('Ana').currentHighBet > 10 ? 'call' : (['raise', 30] as [PlayerActionType, number]));
    await h.hand({ Ben: raise, Ana: () => 'fold', Cem: () => 'fold' });
    await h.settle();
    expect(h.counted).toEqual([]);
    const { playerId, seatToken } = h.of('Ana', 'session:auth').at(-1)!;
    await h.table.connect('Ana2', { pid: playerId, token: seatToken }, 'unreachable');
    await h.hand({ Ana: raise, Ben: () => 'fold', Cem: () => 'fold' });
    await h.settle();
    expect(h.counted).toEqual([expect.objectContaining({ account: 'acc_a', hands: 2 })]);
    h.table.dispose();
  });
});

describe('a Competitive table', () => {
  const COMP = 'COMP-AIZOME-TR4NS';
  const join = (name: string) => ({ type: 'seat:join', seatIndex: 0, name, competitive: { buyIn: 2500, strikesInLast24h: 0, currentRp: 5000 } });
  const at = async (who: TableAccount | 'unreachable' | null) => {
    const h = room({ roomCode: COMP });
    await h.table.connect('Ana', {}, who);
    await h.send('Ana', join('Ana'));
    return h;
  };

  it('takes nobody without an account, whatever the browser says about its RP', async () => {
    for (const [who, code] of [[null, 'ACCOUNT_REQUIRED'], ['unreachable', 'ACCOUNT_UNREACHABLE'], [account('acc_a', 299), 'TIER_LOCKED']] as const) {
      const h = await at(who);
      expect(h.errors('Ana'), code).toEqual([code]);
      expect(h.id('Ana')).toBeUndefined();
      h.table.dispose();
    }
  });

  it('seats an account once', async () => {
    const h = await at(account('acc_a', 300));
    expect(h.id('Ana')).toBeTruthy();
    await h.table.connect('Two', {}, account('acc_a', 300));
    await h.send('Two', join('Two'));
    expect(h.errors('Two')).toEqual(['ACCOUNT_SEATED']);
    h.table.dispose();
  });

  it('settles with the RP and the early leaves of the account and writes it down once', async () => {
    const h = room({ roomCode: COMP });
    const now = Date.now();
    for (const [name, who] of Object.entries({ Ana: account('acc_a', 310, [now - 1000]), Ben: account('acc_b', 900), Cem: account('acc_c', 900) })) {
      await h.table.connect(name, {}, who);
      await h.send(name, join(name));
    }
    await h.send('Ana', { type: 'seat:leave' });
    await h.settle();
    const { settlement } = h.of('Ana', 'competitive:sessionSettled')[0];
    expect(settlement).toMatchObject({ penaltyApplied: true, strikeCount: 2, severity: 'lock_5m', rpDelta: -25, account: { rpBefore: 310, rpAfter: 285, challengeRp: 0 } });
    expect(h.settled).toEqual([{ account: 'acc_a', id: settlement.id, rpDelta: -25, hands: 0, netBb: expect.any(Number), early: true }]);
    h.table.dispose();
  });

  it('names the RP of challenges on their own in the settlement', async () => {
    const h = room({ roomCode: COMP, deals: [{ holes: { Ana: ['AH', '3H'], Ben: ['KS', 'KD'], Cem: ['QS', 'QD'] }, board: FLUSH_BOARD }] });
    for (const [name, id] of [['Ana', 'acc_a'], ['Ben', 'acc_b'], ['Cem', 'acc_c']] as const) {
      await h.table.connect(name, {}, account(id, 400));
      await h.send(name, join(name));
    }
    await h.hand({ Ana: allin, Ben: allin, Cem: allin });
    await h.settle();
    await h.send('Ana', { type: 'seat:leave' });
    await h.settle();
    const { settlement } = h.of('Ana', 'competitive:sessionSettled')[0];
    expect(settlement.account).toEqual({ rpBefore: 400, rpAfter: 403 + settlement.rpDelta, challengeRp: 3 });
    h.table.dispose();
  });

  it('works without accounts as before', async () => {
    const h = room({ roomCode: COMP, accounts: false });
    await h.table.connect('Ana');
    await h.send('Ana', join('Ana'));
    expect(h.errors('Ana')).toEqual([]);
    await h.send('Ana', { type: 'seat:leave' });
    expect(h.of('Ana', 'competitive:sessionSettled')[0].settlement.account).toBeUndefined();
    h.table.dispose();
  });
});

describe('pieces somebody has earned', () => {
  it('show a league rim only on the stool of an account that reached the league', async () => {
    const h = room();
    await h.table.connect('Mina', PUBLIC, { ...account('acc_m'), keepsakes: ['rim_bronze', 'rim_silber'] });
    await h.send('Mina', { type: 'seat:join', seatIndex: 0, name: 'Mina', loadout: { rim: 'rim_silber' } });
    const rim = () => h.state('Mina').seats.find((s) => s?.name === 'Mina')?.rim;
    expect(rim()).toBe('rim_silber');
    await h.send('Mina', { type: 'cosmetics:equip', loadout: { rim: 'rim_gold' } });
    expect(rim()).toBeUndefined();
    h.table.dispose();
  });

  it('are worn by the account that has them and by nobody else', async () => {
    const h = room();
    const worn = (name: string) => h.state('Mina').seats.find((s) => s?.name === name)?.win;
    await h.table.connect('Mina', PUBLIC, { ...account('acc_m'), keepsakes: ['win_gold_seam'] });
    await h.table.connect('Ole', {}, account('acc_o'));
    await h.table.connect('Pia', {}, null);
    for (const name of ['Mina', 'Ole', 'Pia']) await h.send(name, { type: 'seat:join', seatIndex: 0, name, loadout: { win: 'win_gold_seam' } });
    expect(['Mina', 'Ole', 'Pia'].map(worn)).toEqual(['win_gold_seam', undefined, undefined]);
    await h.send('Ole', { type: 'cosmetics:equip', loadout: { win: 'win_gold_seam' } });
    expect(worn('Ole')).toBeUndefined();
    h.table.dispose();
  });
});

describe('hands with the others at the table', () => {
  const holes: Deal = { Ana: ['AH', '3H'], Ben: ['KS', 'KD'], Cem: ['QS', 'QD'] };
  async function privateRoom(o: Parameters<typeof room>[0]) {
    const h = room(o);
    await h.seat({ Ana: account('acc_a'), Ben: account('acc_b'), Cem: null }, { sb: '5', bb: '10', stack: '1000', timer: '25', seats: '6' });
    for (const [i, name] of ['Ben', 'Cem'].entries()) await h.send(name, { type: 'seat:join', seatIndex: i + 1, name });
    return h;
  }
  type Room = Awaited<ReturnType<typeof privateRoom>>;
  async function start(h: Room, plan?: Parameters<Room['hand']>[0]) {
    const played = h.hand(plan);
    await h.send('Ana', { type: 'admin:startHand' });
    await played;
  }

  it('are reported for both accounts, who won against whom and how big the pot was, also in a private round', async () => {
    const h = await privateRoom({ deals: [{ holes, board: FLUSH_BOARD }] });
    await start(h, { Ana: allin, Ben: allin });
    for (const name of ['Ana', 'Ben']) await h.send(name, { type: 'seat:leave' });
    await h.settle();
    const of = (id: string) => h.meetings.filter((m) => m.account === id).flatMap((m) => m.met);
    // Cem is a guest: nobody one can be friends with.
    expect(of('acc_a')).toEqual([{ account: 'acc_b', rivalry: { hands: 1, won: 1, lost: 0, potBb: expect.any(Number), potMine: true } }]);
    expect(of('acc_b')).toEqual([{ account: 'acc_a', rivalry: { hands: 1, won: 0, lost: 1, potBb: of('acc_a')[0].rivalry.potBb, potMine: false } }]);
    expect(of('acc_a')[0].rivalry.potBb).toBeGreaterThanOrEqual(200);
  });

  it('decide nothing when one of the two was not in, and go into the account ten at a time', async () => {
    const h = await privateRoom({});
    await start(h);
    for (let i = 1; i < 10; i++) await h.hand();
    await h.settle();
    const [first] = h.meetings.filter((m) => m.account === 'acc_a');
    expect(first.met).toEqual([{ account: 'acc_b', rivalry: { hands: 10, won: 0, lost: 0, potBb: 0, potMine: false } }]);
  });
});
