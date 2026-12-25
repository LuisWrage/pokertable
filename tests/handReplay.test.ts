import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PokerTable } from '../party/pokerTable';
import type { HandShelf } from '../party/table/keptHands';
import { momentOf, netOf, sentenceOf } from '../shared/replay/handMoment';
import { replayFrames, type HandReplay } from '../shared/replay/handReplay';
import { createShuffledDeck } from '../shared/engine/pokerEngine';
import type { CardCode, ClientMessage, KeptHand, PublicTableState, ServerMessage } from '../shared/types/protocol';
import { randomFrom } from '../shared/utils/seededRandom';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** `cards`: hole cards in deal order (left of the button first), then the board. Burn cards come from the rest. */
function deckOf(holes: string[], board: string): CardCode[] {
  const split = (s: string) => s.split(' ') as CardCode[];
  const hands = holes.map(split);
  const middle = split(board);
  const rest = createShuffledDeck().sort().filter((c) => !hands.flat().includes(c) && !middle.includes(c));
  return [...hands.map((h) => h[0]), ...hands.map((h) => h[1]), rest.shift()!, ...middle.slice(0, 3), rest.shift()!, middle[3], rest.shift()!, middle[4], ...rest];
}

async function openTable({ seats = 3, stack = 200, decks = [] as CardCode[][], seed = 1 } = {}) {
  const inbox = new Map<string, ServerMessage[]>();
  const shelf: Array<{ replay: HandReplay; people: string[] }> = [];
  const handShelf: HandShelf = {
    put: async (replay, people) => {
      shelf.push({ replay: JSON.parse(JSON.stringify(replay)) as HandReplay, people: [...people].sort(([a], [b]) => a - b).map(([, p]) => p.name) });
      return { id: `LINK${shelf.length}`, key: null };
    },
  };
  const random = randomFrom(seed);
  const table = new PokerTable({
    roomCode: 'CLUB-REP22', handShelf,
    deckFactory: () => decks.shift() ?? createShuffledDeck().sort().map((c) => [random(), c] as const).sort((a, b) => a[0] - b[0]).map(([, c]) => c),
    timings: { showWindowMs: 100, showdownHoldMs: 100, runoutStepMs: 10, autoStartDelayMs: 10, rabbitHuntHoldMs: 100 },
    transport: { send: (conn, msg) => void inbox.set(conn, [...(inbox.get(conn) ?? []), JSON.parse(JSON.stringify(msg)) as ServerMessage]) },
  });
  await table.configure({ smallBlind: 5, bigBlind: 10, startingStack: stack, turnTimerSec: 25, maxSeats: seats });
  await table.connect('watcher');
  for (let i = 0; i < seats; i++) {
    await table.connect(`c${i}`);
    await table.handleMessage(`c${i}`, { type: 'seat:join', seatIndex: i, name: `Gast ${i}` });
  }
  const h = {
    table, shelf, random,
    state: () => table.debugServerState(),
    send: (conn: string, msg: ClientMessage) => table.handleMessage(conn, msg),
    act: (action: 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin', amount?: number) => {
      const s = h.state();
      return h.send(`c${s.activeSeatIndex}`, { type: 'game:action', handId: s.handId, actionSeq: s.actionSeq, action, amount });
    },
    of: <T extends ServerMessage['type']>(conn: string, type: T) => (inbox.get(conn) ?? []).filter((m): m is Extract<ServerMessage, { type: T }> => m.type === type),
    tick: async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms);
      await table.idle();
    },
    share: async (seat: number, own: boolean, handId = h.state().handId) => {
      await h.send(`c${seat}`, { type: 'hand:share', handId, own });
      await h.tick(0);
      return shelf.at(-1)!;
    },
    moment: (seat: number): KeptHand | undefined => h.of(`c${seat}`, 'hand:moment').at(-1)?.hand,
  };
  await h.send('c0', { type: 'admin:startHand' });
  await h.tick(10);
  return h;
}

/** What a watcher sees of a hand, without ids, clocks and buttons. */
const seen = (s: PublicTableState, mine: number) => {
  const n = s.config.maxSeats;
  const turn = (i: number | null) => (i === null ? null : (i - mine + n) % n);
  return JSON.stringify({
    street: s.street, board: s.board, pot: s.potTotal, pots: s.sidePots.map((p) => p.amount), high: s.currentHighBet, on: turn(s.activeSeatIndex),
    back: s.uncalledReturn ? [turn(s.uncalledReturn.seatIndex), s.uncalledReturn.amount] : null, rabbit: s.rabbitHuntCards,
    won: s.lastHandLog?.handId === s.handId ? s.lastHandLog.winners.map((w) => [w.name, w.amount, w.handName]) : null,
    seats: Array.from({ length: n }, (_, i) => s.seats[(i + mine) % n]).map((p) => p?.hasCards && {
      name: p.name, stack: p.stack, bet: p.currentBet, in: p.totalCommitted, status: p.status, label: p.lastActionLabel,
      ...(p.seatIndex === mine ? {} : { cards: p.holeCards, shown: p.shownCardIndices, seq: p.revealSeq }),
    }),
  });
};
/** Only what changed: the server also sends again for reasons nobody sees. */
const once = (list: string[]) => list.filter((x, i) => x !== list[i - 1]);

describe('a replay', () => {
  it.each(Array.from({ length: 12 }, (_, i) => [i + 1, 2 + (i % 5)]))('shows what a watcher saw, seed %i with %i players', async (seed, seats) => {
    const h = await openTable({ seats, seed, stack: 300 });
    const compared = new Set<string>();
    for (let step = 0; step < 900 && compared.size < 30; step++) {
      const s = h.state();
      if (s.activeSeatIndex !== null) {
        const seat = s.seats[s.activeSeatIndex]!;
        const toCall = s.currentHighBet - seat.currentBet;
        const roll = h.random();
        if (roll < 0.08) await h.act('allin');
        else if (roll < 0.25) await h.act(s.currentHighBet ? 'raise' : 'bet', Math.min(seat.currentBet + seat.stack, s.minRaiseTo + 7));
        else if (roll < 0.35 && toCall) await h.act('fold');
        if (h.state().actionSeq === s.actionSeq) await h.act(toCall ? 'call' : 'check');
        continue;
      }
      if (s.showWindowHandId === s.handId && !compared.has(s.handId)) {
        const { handId } = s;
        if (h.random() < 0.4) await h.send(`c${s.dealerSeatIndex}`, { type: 'table:revealRemainingBoard' });
        const played = s.seats.filter((p) => p?.serverHoleCards?.length);
        const shows = played[Math.floor(h.random() * played.length)]!;
        if (s.street !== 'showdown' && h.random() < 0.6) await h.send(`c${shows.seatIndex}`, { type: 'game:showCards', handId, mode: h.random() < 0.5 ? 'both' : 'one', cardIndex: 1 });
        const mine = played[Math.floor(h.random() * played.length)]!.seatIndex;
        const { replay } = await h.share(mine, false);
        const watched = h.of('watcher', 'state:sync').map((m) => m.state).filter((x) => x.handId === handId && x.street !== 'waiting');
        // Whoever shares sees their own open cards from the start, a watcher at the table did not.
        expect(once(replayFrames(replay).map((f) => seen(f.state, 0))), `seed ${seed}, ${handId}`).toEqual(once(watched.map((x) => seen(x, mine))));
        compared.add(handId);
        for (const p of s.seats) if (p && p.stack === 0) {
          await h.send(`c${p.seatIndex}`, { type: 'game:requestRebuy', amount: 300 });
          await h.send('c0', { type: 'admin:approveRebuy', playerId: p.playerId, approved: true });
        }
      }
      await h.tick(60);
    }
    expect(compared.size).toBeGreaterThan(20);
  });

  it('holds no card that nobody showed, and the own ones only on request', async () => {
    const h = await openTable({ decks: [deckOf(['AS AD', '7C 2D', 'KS KD'], '3S 4S 8H 9C JD')] });
    await h.act('raise', 30);
    await h.act('fold');
    await h.act('fold');
    const winner = h.state().dealerSeatIndex;
    const without = await h.share(winner, false);
    expect(JSON.stringify(without.replay)).not.toMatch(/[2-9TJQKA][SHDC]"/);
    const withOwn = await h.share(winner, true);
    expect(withOwn.replay.seats.map((s) => s.cards ?? null)).toEqual([['KS', 'KD'], null, null]);
    expect(withOwn.people[0]).toBe(`Gast ${winner}`);
    expect(JSON.stringify(withOwn.replay)).not.toContain(h.state().seats[winner]!.playerId);
    expect(h.of(`c${winner}`, 'hand:shared').map((m) => [m.id, m.own])).toEqual([['LINK1', false], ['LINK2', true]]);
    // The same choice again is the same link.
    await h.share(winner, true);
    expect(h.shelf).toHaveLength(2);
  });

  it('is refused for a hand of others and while the hand runs', async () => {
    const h = await openTable();
    const { handId } = h.state();
    await h.send('c0', { type: 'hand:share', handId, own: true });
    await h.tick(0);
    expect([h.shelf.length, h.of('c0', 'error').at(-1)?.code]).toEqual([0, 'SHARE_FAILED']);
    await h.send('watcher', { type: 'hand:list' });
    expect(h.of('watcher', 'error').at(-1)?.code).toBe('NOT_SEATED');
  });
});

describe('a moment', () => {
  /** Everybody all in before the flop; hands by seat 0, 1, 2. The button of the first hand is on seat 0. */
  const allIn = async (hands: [string, string, string], board: string) => {
    const h = await openTable({ decks: [deckOf([hands[1], hands[2], hands[0]], board)] });
    for (let i = 0; i < 3; i++) await h.act('allin');
    await h.tick(60);
    expect(h.state().street).toBe('showdown');
    return h;
  };

  it('is the last card that turns the hand', async () => {
    const h = await allIn(['AS KS', 'QC QD', '7H 2C'], 'QS 5S 8D 9H 3S');
    expect(h.moment(0)).toMatchObject({ moment: true, sentence: 'Gast 0 trifft den Flush am River', net: 400 });
    expect(h.moment(0)).not.toHaveProperty('withOwnCards');
  });

  it('is a full house, won or lost', async () => {
    const h = await allIn(['AS AD', 'KC KD', '7H 2C'], 'AH KH 5D 5S 9C');
    expect([h.moment(0)?.sentence, h.moment(1)?.sentence]).toEqual(['Gast 0 gewinnt mit einem Full House', 'Gast 1 verliert mit einem Full House']);
  });

  it('is somebody who loses everything', async () => {
    const h = await allIn(['AS AD', 'KC QD', '7H 2C'], '3S 4D 8H 9C JD');
    expect(h.moment(0)?.sentence).toBe('Gast 0 schickt 2 Spieler vom Tisch');
    expect(h.moment(1)).toBeUndefined();
  });

  it('is a bluff once both cards are shown, and a strong hand nobody has seen only with the own cards', async () => {
    const bluff = await openTable({ seats: 2, decks: [deckOf(['7S 2D', 'KC QD'], '3S 4D 8H 9C JD')] });
    const play = async (h: Awaited<ReturnType<typeof openTable>>) => {
      await h.act('call');
      while (h.state().street !== 'river') await h.act('check');
      if (h.state().activeSeatIndex !== 1) await h.act('check');
      await h.act('bet', 50);
      await h.act('fold');
    };
    await play(bluff);
    expect(bluff.moment(1)).toBeUndefined();
    await bluff.send('c1', { type: 'game:showCards', handId: bluff.state().handId, mode: 'both' });
    expect(bluff.moment(1)?.sentence).toBe('Gast 1 blufft alle raus');

    const strong = await openTable({ seats: 2, decks: [deckOf(['8S 8D', 'KC QD'], '3S 8C 8H 9C JD')] });
    await play(strong);
    expect(strong.moment(1)).toMatchObject({ sentence: 'Gast 1 gewinnt ohne Showdown', withOwnCards: 'Gast 1 gewinnt mit einem Vierling' });
  });
});

describe('the list of the last hands', () => {
  it('has the hands of this player, newest first, with what they won or lost', async () => {
    const h = await openTable();
    for (let hand = 0; hand < 3; hand++) {
      await h.act('fold');
      await h.act('fold');
      await h.tick(110);
    }
    await h.send('c1', { type: 'hand:list' });
    const { hands } = h.of('c1', 'hand:list').at(-1)!;
    // Two folds, the big blind takes the small one: every place once.
    expect(hands.map((x) => x.net).sort((x, y) => x - y)).toEqual([-5, 0, 5]);
    expect(hands.map((x) => x.handId.split('-')[0])).toEqual(['3', '2', '1']);
    const { replay } = await h.share(1, false, hands[0].handId);
    expect([netOf(replay), sentenceOf(replay), momentOf(replay)]).toEqual([hands[0].net, hands[0].sentence, null]);
  });
});
