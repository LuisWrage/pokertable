import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PokerTable } from '../party/pokerTable';
import { createShuffledDeck } from '../shared/engine/pokerEngine';
import type { ClientMessage, PublicTableState } from '../shared/types/protocol';
import {
  CHIP_DENOMINATIONS,
  KYOTO_CLAY_CHIPS,
  POT_PILE_MAX,
  addChips,
  buildHeroRow,
  buildStackPile,
  chipAt,
  chipsIn,
  countChips,
  pileColumns,
  placeIn,
  splitChips,
  stackKinds,
  tableChips,
  takeChips,
  valueOf,
  withoutChips,
  type ChipCount,
} from '../src/utils/chipBreakdown';
import { chipsAt, nextLedger, type ChipLedger } from '../src/utils/chipLedger';
import { stageShowdown } from '../src/utils/showdownStages';
import { diffSeatActions } from '../src/hooks/useSeatActionEvents';

const colours = (c: ChipCount) => CHIP_DENOMINATIONS.filter((d) => c[d]);

describe('one set of chip values per table', () => {
  it('starts with the largest chip that pays both blinds without change', () => {
    expect(tableChips(1, 2)).toEqual([1, 5, 25, 100]);
    expect(tableChips(5, 10)).toEqual([5, 25, 100, 500]);
    expect(tableChips(10, 20)).toEqual([5, 25, 100, 500]);
    expect(tableChips(25, 50)).toEqual([25, 100, 500, 1000]);
    expect(tableChips(50, 100)).toEqual([25, 100, 500, 1000]);
    expect(tableChips(100, 200)).toEqual([100, 500, 1000]);
    expect(tableChips(500, 1000)).toEqual([500, 1000]);
    expect(tableChips(2500, 5000)).toEqual([500, 1000]);
  });

  it('every value has its own colour', () => {
    const faces = CHIP_DENOMINATIONS.map((d) => KYOTO_CLAY_CHIPS[d].face);
    expect(new Set(faces).size).toBe(CHIP_DENOMINATIONS.length);
  });

  it('a stack shows table values only and always the chip its blinds are paid with', () => {
    const set = tableChips(5, 10);
    for (const stack of [3, 5, 40, 990, 1000, 2500, 2505, 40_000]) {
      const kinds = buildStackPile(stack, set).map((c) => c.denomination);
      expect(kinds.every((d) => set.includes(d))).toBe(true);
      expect(kinds).toContain(5);
    }
    expect(stackKinds(set, 1000)).toEqual([100, 25, 5]);
    expect(stackKinds(set, 1000, 4)).toEqual([500, 100, 25, 5]);
    expect(stackKinds(set, 9000)).toEqual([500, 100, 5]);
  });

  it('the hero row adds up to the stack and keeps its values while chips are staged', () => {
    const set = tableChips(5, 10);
    const row = { columns: 4, pitch: 30 };
    const full = buildHeroRow(1000, 1000, set, 0, row);
    expect(full.map((c) => c.denomination)).toEqual([500, 100, 25, 5]);
    expect(full.map((c) => c.offsetX)).toEqual([-45, -15, 15, 45]);
    expect(full.every((c) => c.count >= 1 && c.count <= 7)).toBe(true);
    expect(valueOf(chipsIn(full))).toBe(1000);
    expect(buildHeroRow(80, 1000, set, 0, row).map((c) => c.denomination)).toEqual([25, 5]);
    expect(buildHeroRow(0, 1000, set, 0, row)).toEqual([]);
  });
});

describe('counted chips', () => {
  it('counts a bet out exactly, in at most two colours', () => {
    const set = tableChips(5, 10);
    for (const [amount, chips] of [[5, { 5: 1 }], [10, { 5: 2 }], [30, { 25: 1, 5: 1 }], [65, { 25: 2, 5: 3 }], [250, { 100: 2, 25: 2 }], [600, { 500: 1, 100: 1 }]] as const) {
      expect(countChips(amount, set)).toEqual(chips);
    }
    for (let a = 5; a <= 500; a += 5) {
      const c = countChips(a, set);
      expect(colours(c).length).toBeLessThanOrEqual(2);
      expect(valueOf(c)).toBeLessThanOrEqual(a);
    }
    expect(countChips(3, set)).toEqual({ 5: 1 });
    expect(countChips(0, set)).toEqual({});
  });

  it('prefers the colours that already lie there', () => {
    // 100 on top of red and green: four green ones instead of a third colour.
    expect(countChips(100, [100, 25, 5], { 25: 1, 5: 2 })).toEqual({ 25: 4 });
  });

  it('takes and splits piles without changing a chip', () => {
    const pile: ChipCount = { 100: 3, 25: 4, 5: 6 };
    const taken = takeChips(pile, 230);
    expect(taken).toEqual({ 100: 2, 25: 1, 5: 1 });
    expect(addChips(taken, withoutChips(pile, taken))).toEqual(pile);
    expect(valueOf(takeChips({ 25: 1 }, 25))).toBe(0); // one chip stays
    const parts = splitChips(pile, [100, 100, 100]);
    expect(parts.reduce(addChips, {})).toEqual(pile);
    expect(parts.every((p) => valueOf(p) > 0)).toBe(true);
  });

  it('shows every colour as long as a column has room, the biggest on top', () => {
    const cols = pileColumns({ 500: 1, 100: 7, 25: 7, 5: 7 }, { columns: 2, perColumn: 5 }, 1);
    expect(cols).toHaveLength(2);
    expect(cols[0]!.mixed).toEqual([25, 100, 100, 100, 500]);
    expect(chipAt(cols[0]!, 0).denomination).toBe(25);
    expect(chipAt(cols[0]!, 4).denomination).toBe(500);
    expect(cols[1]!.denomination).toBe(5);
    expect(colours(chipsIn(cols))).toEqual([500, 100, 25, 5]);
    expect(pileColumns({}, POT_PILE_MAX, 1)).toEqual([]);
  });

  it('a moving column belongs on the column of its colour, on top of the chips lying there', () => {
    const max = { columns: 2, perColumn: 6 };
    const [bet] = pileColumns({ 5: 2 }, max, 1);
    const rest = pileColumns({ 25: 1, 5: 5 }, max, 1);
    expect(placeIn(bet!, rest)).toEqual({ x: rest[1]!.offsetX, y: rest[1]!.offsetY - 3 * 2.6 });
    expect(placeIn(bet!, undefined)).toEqual({ x: bet!.offsetX, y: bet!.offsetY });
  });
});

/* A whole evening on the real server table: every snapshot goes through the book like it does on a client. */
describe('chips are only moved, never exchanged', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-21T20:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const rng = (seed: number) => () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };

  it.each([[5, 10, 1], [25, 50, 2], [50, 100, 3], [100, 200, 4]])('blinds %i/%i', async (sb, bb, seed) => {
    const rand = rng(seed * 7919);
    const views: PublicTableState[] = [];
    let last: PublicTableState | null = null;
    const table = new PokerTable({
      roomCode: 'CLUB-CHIP',
      // Seeded like the actions: the same hands in every run.
      deckFactory: () => {
        const deck = createShuffledDeck();
        deck.sort();
        for (let i = deck.length - 1; i > 0; i--) {
          const j = Math.floor(rand() * (i + 1));
          [deck[i], deck[j]] = [deck[j]!, deck[i]!];
        }
        return deck;
      },
      transport: {
        send(conn, msg) {
          if (msg.type !== 'state:sync' || conn !== 'c0') return;
          const next = JSON.parse(JSON.stringify(msg.state)) as PublicTableState;
          for (const v of stageShowdown(last, next, 0)?.map((s) => s.state) ?? [next]) views.push(v);
          last = next;
        },
        close() {},
      },
    });
    const send = (i: number, msg: ClientMessage) => table.handleMessage(`c${i}`, msg);
    await table.configure({ smallBlind: sb, bigBlind: bb, startingStack: bb * 200, turnTimerSec: 60, maxSeats: 4 });
    for (let i = 0; i < 4; i++) {
      await table.connect(`c${i}`, {});
      await send(i, { type: 'seat:join', seatIndex: i, name: `P${i}` });
    }
    await send(0, { type: 'admin:startHand' });
    for (let k = 0; k < 900; k++) {
      const st: PublicTableState = table.viewFor(null);
      const a = st.activeSeatIndex;
      if (a === null) {
        await vi.advanceTimersByTimeAsync(4000);
        await table.idle();
        continue;
      }
      const seat = st.seats[a]!;
      const r = rand();
      const base = { type: 'game:action' as const, handId: st.handId, actionSeq: st.actionSeq };
      const top = seat.currentBet + seat.stack;
      const to = Math.min(top, st.minRaiseTo + Math.floor(rand() * 6) * sb + (rand() < 0.2 ? 3 : 0));
      if (r < 0.015) await send(a, { ...base, action: 'allin' });
      else if (r < 0.3 && top > st.minRaiseTo) await send(a, { ...base, action: st.currentHighBet > 0 ? 'raise' : 'bet', amount: to });
      else if (r < 0.42 && st.currentHighBet > seat.currentBet) await send(a, { ...base, action: 'fold' });
      else await send(a, { ...base, action: st.currentHighBet > seat.currentBet ? 'call' : 'check' });
    }

    const set = tableChips(sb, bb);
    const src = { stackPile: (i: number, stack: number) => buildStackPile(stack, set, i) };
    let book: ChipLedger | null = null;
    let prev: PublicTableState | null = null;
    const seen = { hands: new Set<string>(), collect: 0, allin: 0, ret: 0, win: 0, split: 0 };
    for (const next of views) {
      const before: ChipLedger | null = book;
      book = nextLedger(before, prev, next, src);
      const same = !!before && prev?.handId === next.handId;
      const events = diffSeatActions(prev, next);
      seen.hands.add(next.handId);
      for (const c of [book.pot, ...Object.values(book.bets).map((p) => p.chips)]) expect(colours(c).every((d) => set.includes(d))).toBe(true);
      for (const s of next.seats) {
        if (!s || s.currentBet <= 0) continue;
        expect(book.bets[s.seatIndex]!.total).toBe(s.currentBet);
        expect(valueOf(chipsAt(book, book.bets[s.seatIndex], s.currentBet))).toBeGreaterThan(0);
      }
      if (same) {
        // An action only adds chips to what lay there, a sweep carries exactly the bets into the pot.
        for (const ev of events) {
          if (ev.amount <= 0) continue;
          const old: ChipCount = before.bets[ev.seatIndex]?.chips ?? {};
          if (ev.kind === 'allin') seen.allin++;
          if (ev.kind === 'call' || ev.kind === 'bet' || ev.kind === 'raise' || ev.kind === 'allin') {
            const now: ChipCount = (book.bets[ev.seatIndex] ?? book.swept[ev.seatIndex])!.chips;
            expect(now).toEqual(addChips(old, book.moved[ev.seatIndex]!));
          }
        }
        const swept = events.filter((e) => e.kind === 'collect');
        if (swept.length > 0) {
          seen.collect++;
          const all = swept.reduce<ChipCount>((sum, e) => addChips(sum, book!.swept[e.seatIndex]!.chips), before.pot);
          expect(book.potWithReturn ?? book.pot).toEqual(all);
          expect(book.bets).toEqual({});
        }
        const back = events.find((e) => e.kind === 'return');
        if (back) {
          seen.ret++;
          expect(valueOf(book.returned[back.seatIndex]!)).toBeGreaterThan(0);
        }
        const wins = events.filter((e) => e.kind === 'win');
        if (wins.length > 0) {
          seen.win++;
          if (wins.length > 1) seen.split++;
          for (const w of wins) expect(valueOf(book.won[w.playerId]!), `${next.handId} ${w.playerId}`).toBeGreaterThan(0);
          if (wins.length === 1) expect(book.won[wins[0]!.playerId]).toEqual(book.pot);
        }
      }
      prev = next;
    }
    expect(seen.hands.size).toBeGreaterThan(8);
    expect(seen.collect).toBeGreaterThan(15);
    expect(seen.win).toBeGreaterThan(8);
    expect(seen.allin).toBeGreaterThan(0);
  });

  describe('chip set of the pot', () => {
    type Seat = { bet: number; total: number; chips?: string; id?: string } | null;
    const at = (seats: Seat[], over: Partial<PublicTableState> = {}) => ({
      roomCode: 'R', handId: 'h', actionSeq: 1, street: 'flop', config: { smallBlind: 5, bigBlind: 10 }, lastHandLog: null,
      potTotal: seats.reduce((n, s) => n + (s?.total ?? 0), 0),
      seats: seats.map((s, i) => s && { seatIndex: i, playerId: s.id ?? `p${i}`, stack: 900, currentBet: s.bet, totalCommitted: s.total, status: 'active', chips: s.chips }),
      ...over,
    }) as unknown as PublicTableState;
    const src = { stackPile: (i: number, stack: number) => buildStackPile(stack, [5, 25, 100, 500], i) };
    const play = (views: PublicTableState[]) => views.reduce<{ book: ChipLedger | null; prev: PublicTableState | null }>(
      ({ book, prev }, next) => ({ book: nextLedger(book, prev, next, src), prev: next }), { book: null, prev: null }).book!;
    const A = 'chips_pearl';
    const B = 'chips_copper_ivory';

    it('is the one of whoever put in the most, the raiser before the callers', () => {
      const open = at([{ bet: 5, total: 5, chips: A }, { bet: 10, total: 10, chips: B }, { bet: 0, total: 0 }]);
      const raise = at([{ bet: 40, total: 40, chips: A }, { bet: 10, total: 10, chips: B }, { bet: 0, total: 0 }]);
      const call = at([{ bet: 0, total: 40, chips: A }, { bet: 0, total: 40, chips: B }, { bet: 0, total: 0 }]);
      expect(play([open, raise, call]).potSkin).toBe(A);
      expect(play([open, raise, call]).skins).toEqual({ 0: A, 1: B, 2: undefined });
    });

    it('changes with the next sweep, not with the bet, and can be plain clay', () => {
      const flop = at([{ bet: 0, total: 40, chips: A }, { bet: 0, total: 40 }]);
      const bet = at([{ bet: 0, total: 40, chips: A }, { bet: 60, total: 100 }]);
      const call = at([{ bet: 0, total: 100, chips: A }, { bet: 0, total: 100 }], { street: 'turn' });
      expect(play([flop]).potSkin).toBe(A);
      expect(play([flop, bet]).potSkin).toBe(A);
      expect(play([flop, bet, call]).potSkin).toBeUndefined();
    });

    it('stays known when the player has left, and starts anew with the next hand', () => {
      const flop = at([{ bet: 0, total: 40, chips: A }, { bet: 30, total: 40, chips: B }, { bet: 30, total: 30 }]);
      const gone = at([null, { bet: 0, total: 40, chips: B }, { bet: 0, total: 40 }], { potTotal: 120, street: 'turn' });
      expect(play([flop, gone]).potSkin).toBe(A);
      const next = at([null, { bet: 10, total: 10, chips: B }, { bet: 5, total: 5 }], { handId: 'h2' });
      expect(play([flop, gone, next])).toMatchObject({ potSkin: B, lead: { playerId: 'p1', amount: 10 } });
    });
  });

  it('shows an unknown amount in the table values (joined mid-hand)', () => {
    const seat = (i: number, currentBet: number) => ({ seatIndex: i, playerId: `p${i}`, stack: 900, currentBet, status: 'active' });
    const state = { roomCode: 'R', handId: 'h', config: { smallBlind: 5, bigBlind: 10 }, potTotal: 90, seats: [seat(0, 30), seat(1, 30)] } as unknown as PublicTableState;
    const book = nextLedger(null, null, state, { stackPile: (i, stack) => buildStackPile(stack, [5, 25, 100, 500], i) });
    expect(book.pot).toEqual({ 25: 1, 5: 1 });
    expect(chipsAt(book, book.bets[0], 30)).toEqual({ 25: 1, 5: 1 });
    expect(chipsAt(book, book.bets[0], 10)).toEqual({ 5: 2 });
  });
});
