import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PokerTable } from '../party/pokerTable';
import { parseClientMessage } from '../party/clientMessages';
import { createCasualEconomyAdapter } from '../shared/engine/economyHooks';
import { createShuffledDeck, drawRabbitHuntCards } from '../shared/engine/pokerEngine';
import type { CardCode, ClientMessage, PlayerActionType, PublicTableState, ServerMessage } from '../shared/types/protocol';

/* ----------------------------------------------------------------------------------------- */
/* Harness (same shape as tests/pokerRoom.test.ts, trimmed to what the rabbit hunt needs)     */
/* ----------------------------------------------------------------------------------------- */

const ALL_CARDS: CardCode[] = (() => {
  const out: CardCode[] = [];
  for (const s of ['S', 'H', 'D', 'C']) for (const r of 'AKQJT98765432') out.push(`${r}${s}` as CardCode);
  return out;
})();

/** Deals `holes` (clockwise from left of the button), then burn + flop, burn + turn, burn + river from `board`. */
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

function makeHarness(decks: CardCode[][]) {
  const inbox = new Map<string, ServerMessage[]>();
  const queue = [...decks];
  const table = new PokerTable({
    roomCode: 'CLUB-RABBIT',
    economy: createCasualEconomyAdapter(() => {}),
    deckFactory: () => queue.shift() ?? createShuffledDeck(),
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
    async send(conn: string, msg: ClientMessage) {
      await table.handleRaw(conn, JSON.stringify(msg));
    },
    state(conn: string): PublicTableState {
      const syncs = h.messages(conn).filter((m) => m.type === 'state:sync');
      const last = syncs[syncs.length - 1];
      if (!last || last.type !== 'state:sync') throw new Error(`no state for ${conn}`);
      return last.state;
    },
    lastError(conn: string): string | undefined {
      const e = h.messages(conn).flatMap((m) => (m.type === 'error' ? [m.code] : []));
      return e[e.length - 1];
    },
    async act(conn: string, action: PlayerActionType, amount?: number) {
      const s = h.state(conn);
      await h.send(conn, { type: 'game:action', handId: s.handId, actionSeq: s.actionSeq, action, amount });
    },
    reveal: (conn: string) => h.send(conn, { type: 'table:revealRemainingBoard' }),
    async tick(ms: number) {
      await vi.advanceTimersByTimeAsync(ms);
      await table.idle();
    },
  };
  return h;
}

type Harness = ReturnType<typeof makeHarness>;

/** Heads-up: Anna (host) on seat 0 gets the dealer button in hand 1; Ben on seat 1. Plus a spectator. */
async function setupHeadsUp(h: Harness) {
  await h.table.connect('a', { sb: '10', bb: '20', stack: '2000', timer: '25', seats: '6' });
  await h.table.connect('b', {});
  await h.table.connect('spec', {});
  await h.send('a', { type: 'seat:join', seatIndex: 0, name: 'Anna' });
  await h.send('b', { type: 'seat:join', seatIndex: 1, name: 'Ben' });
  await h.send('a', { type: 'admin:startHand' });
  expect(h.state('a').dealerSeatIndex).toBe(0);
}

// Heads-up deal order: seat 1 (Ben), seat 0 (Anna).
const BOARD: CardCode[] = ['2C', '7D', '4H', '3S', '5D'];
const DECK = () => riggedDeck([['QC', 'JC'], ['9S', '9D']], BOARD);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-15T20:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('drawRabbitHuntCards (engine, read-only)', () => {
  it('reads the remaining cards in deal order with burns and never mutates the deck', () => {
    const rest: CardCode[] = ['2S', 'AS', 'KS', 'QS', '3S', 'JS', '4S', 'TS', '5S'];
    const copy = [...rest];
    expect(drawRabbitHuntCards(rest, 0)).toEqual(['AS', 'KS', 'QS', 'JS', 'TS']);
    expect(drawRabbitHuntCards(rest, 3)).toEqual(['AS', 'QS']);
    expect(drawRabbitHuntCards(rest, 4)).toEqual(['AS']);
    expect(drawRabbitHuntCards(rest, 5)).toEqual([]);
    expect(rest).toEqual(copy);
  });

  it('accepts the client message structurally', () => {
    expect(parseClientMessage(JSON.stringify({ type: 'table:revealRemainingBoard' }))).toEqual({
      ok: true,
      msg: { type: 'table:revealRemainingBoard' },
    });
  });
});

describe('PokerTable — dealer rabbit hunt ("Letzte Karten aufdecken")', () => {
  it('preflop fold win: the dealer reveals the real 5 cards that would have come; pot, winners and ledger board stay', async () => {
    const h = makeHarness([DECK()]);
    await setupHeadsUp(h);
    const handId = h.state('a').handId;

    await h.reveal('a');
    expect(h.lastError('a')).toBe('REVEAL_NOT_ALLOWED'); // hand still running
    expect(h.state('a').rabbitHuntCards).toEqual([]);

    await h.act('a', 'fold'); // Anna (button/SB) folds -> Ben wins without showdown
    const before = h.state('spec');
    expect(before.canDealerRevealRemainingBoard).toBe(true);
    expect(before.board).toEqual([]);
    expect(before.lastHandLog?.board).toEqual([]);

    await h.reveal('a');
    for (const conn of ['a', 'b', 'spec']) {
      const s = h.state(conn);
      expect(s.handId).toBe(handId);
      expect(s.rabbitHuntCards).toEqual(BOARD);
      expect(s.canDealerRevealRemainingBoard).toBe(false);
      expect(s.board).toEqual([]); // the real board never changes
      expect(s.lastHandLog?.board).toEqual([]); // ledger untouched
      expect(s.lastHandLog?.winners).toEqual(before.lastHandLog?.winners);
      expect(s.seats[0]?.stack).toBe(before.seats[0]?.stack);
      expect(s.seats[1]?.stack).toBe(before.seats[1]?.stack);
    }

    await h.reveal('a'); // only once per hand
    expect(h.lastError('a')).toBe('REVEAL_NOT_ALLOWED');
    expect(h.state('a').rabbitHuntCards).toEqual(BOARD);
  });

  it('flop / turn fold: reveals exactly the missing cards (5 - board.length) with the regular burn order', async () => {
    const h = makeHarness([DECK()]);
    await setupHeadsUp(h);
    await h.act('a', 'call');
    await h.act('b', 'check'); // flop
    expect(h.state('a').board).toEqual(BOARD.slice(0, 3));
    await h.act('b', 'check');
    await h.act('a', 'check'); // turn
    expect(h.state('a').board).toEqual(BOARD.slice(0, 4));
    await h.act('b', 'bet', 40);
    await h.act('a', 'fold');

    await h.reveal('a');
    const s = h.state('b');
    expect(s.rabbitHuntCards).toEqual([BOARD[4]]);
    expect(s.board).toEqual(BOARD.slice(0, 4));
    expect(s.lastHandLog?.board).toEqual(BOARD.slice(0, 4));
  });

  it('restarts the post-hand timer once (>= 5 s from the click) and clears everything with the next hand', async () => {
    const h = makeHarness([DECK()]);
    await setupHeadsUp(h);
    const handId = h.state('a').handId;
    await h.act('a', 'fold');
    const foldAt = Date.now();
    expect(h.state('b').nextHandAt).toBe(foldAt + 4000);

    await h.tick(3000);
    await h.reveal('a');
    const revealAt = Date.now();
    expect(h.state('b').nextHandAt).toBe(revealAt + 5000);
    expect(h.state('spec').nextHandAt).toBe(revealAt + 5000);

    await h.tick(4999);
    expect(h.state('a').handId).toBe(handId); // the old 4 s window (t = 4000) no longer deals
    await h.tick(1);
    const next = h.state('a');
    expect(next.handId).not.toBe(handId);
    expect(next.rabbitHuntCards).toEqual([]);
    expect(next.canDealerRevealRemainingBoard).toBe(false);
    expect(next.nextHandAt).toBeNull();
  });

  it('rejects the non-dealer, a complete board (showdown) and a reveal during a running hand', async () => {
    const h = makeHarness([DECK(), DECK()]);
    await setupHeadsUp(h);
    await h.act('a', 'fold');

    await h.reveal('b'); // Ben won, but Anna holds the button
    expect(h.lastError('b')).toBe('REVEAL_NOT_ALLOWED');
    expect(h.state('spec').rabbitHuntCards).toEqual([]);
    expect(h.state('spec').canDealerRevealRemainingBoard).toBe(true);

    await h.tick(4000); // hand 2: Ben has the button
    expect(h.state('a').dealerSeatIndex).toBe(1);
    await h.reveal('b');
    expect(h.lastError('b')).toBe('REVEAL_NOT_ALLOWED'); // hand running
    // Ben (button/SB) calls, then check down to the showdown.
    await h.act('b', 'call');
    await h.act('a', 'check');
    for (let street = 0; street < 3; street++) {
      await h.act('a', 'check');
      await h.act('b', 'check');
    }
    const s = h.state('b');
    expect(s.board).toHaveLength(5);
    expect(s.canDealerRevealRemainingBoard).toBe(false);
    const errorsBefore = h.messages('b').filter((m) => m.type === 'error').length;
    await h.reveal('b');
    expect(h.messages('b').filter((m) => m.type === 'error').length).toBe(errorsBefore + 1);
    expect(h.lastError('b')).toBe('REVEAL_NOT_ALLOWED');
    expect(h.state('b').rabbitHuntCards).toEqual([]);
  });

  it('never leaks the remaining deck to any connection before the reveal', async () => {
    const h = makeHarness([DECK()]);
    await setupHeadsUp(h);
    await h.act('a', 'fold');
    await h.tick(1000);
    for (const conn of ['a', 'b', 'spec']) {
      const wire = JSON.stringify(h.messages(conn));
      expect(wire).not.toContain('"deck"');
      for (const card of BOARD) expect(wire).not.toContain(`"${card}"`);
      expect(h.state(conn).rabbitHuntCards).toEqual([]);
    }
  });
});
