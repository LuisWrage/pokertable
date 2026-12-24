import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PokerTable } from '../party/pokerTable';
import { createCasualEconomyAdapter } from '../shared/engine/economyHooks';
import { createShuffledDeck } from '../shared/engine/pokerEngine';
import type { CardCode, ClientMessage, PlayerActionType, PublicTableState, ServerMessage } from '../shared/types/protocol';

/* Minimal harness (same transport serialization as tests/pokerRoom.test.ts). */
const ALL_CARDS: CardCode[] = (() => {
  const out: CardCode[] = [];
  for (const s of ['S', 'H', 'D', 'C']) for (const r of 'AKQJT98765432') out.push(`${r}${s}` as CardCode);
  return out;
})();

function riggedDeck(holes: Array<[CardCode, CardCode]>, board: CardCode[]): CardCode[] {
  const used = new Set<CardCode>([...holes.flat(), ...board]);
  const filler = ALL_CARDS.filter((c) => !used.has(c));
  const deck: CardCode[] = [];
  for (let r = 0; r < 2; r++) for (const h of holes) deck.push(h[r]);
  deck.push(filler.shift()!, board[0], board[1], board[2]);
  deck.push(filler.shift()!, board[3]);
  deck.push(filler.shift()!, board[4]);
  deck.push(...filler);
  return deck;
}

function makeHarness(decks: CardCode[][]) {
  const inbox = new Map<string, ServerMessage[]>();
  const queue = [...decks];
  const table = new PokerTable({
    roomCode: 'CLUB-PRIV',
    economy: createCasualEconomyAdapter(() => {}),
    deckFactory: () => queue.shift() ?? createShuffledDeck(),
    transport: {
      send(connId, msg) {
        const list = inbox.get(connId) ?? [];
        list.push(JSON.parse(JSON.stringify(msg)) as ServerMessage);
        inbox.set(connId, list);
      },
      close() {},
    },
  });
  const h = {
    async send(conn: string, msg: ClientMessage) {
      await table.handleRaw(conn, JSON.stringify(msg));
    },
    state(conn: string): PublicTableState {
      const syncs = (inbox.get(conn) ?? []).filter((m) => m.type === 'state:sync');
      const last = syncs[syncs.length - 1];
      if (!last || last.type !== 'state:sync') throw new Error(`no state for ${conn}`);
      return last.state;
    },
    playerId(conn: string): string {
      const a = (inbox.get(conn) ?? []).filter((m) => m.type === 'session:auth');
      const last = a[a.length - 1];
      if (!last || last.type !== 'session:auth') throw new Error(`no auth for ${conn}`);
      return last.playerId;
    },
    async act(conn: string, action: PlayerActionType, amount?: number) {
      const s = h.state(conn);
      await h.send(conn, { type: 'game:action', handId: s.handId, actionSeq: s.actionSeq, action, amount });
    },
    async setup() {
      await table.connect('a', { sb: '10', bb: '20', stack: '2000', timer: '25', seats: '6' });
      await table.connect('b', {});
      await table.connect('spec', {});
      await table.connect('c', {});
      await table.connect('d', {});
      await h.send('a', { type: 'seat:join', seatIndex: 0, name: 'Anna' });
      await h.send('b', { type: 'seat:join', seatIndex: 1, name: 'Ben' });
      return { a: h.playerId('a'), b: h.playerId('b') };
    },
  };
  return h;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-15T20:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('lastHandLog.revealedHoleCards — winner hand cards for the ledger', () => {
  it('a showdown winner carries the two tabled hole cards for every viewer', async () => {
    // Heads-up, button seat 0 -> deal order seat1 (Ben), seat0 (Anna). Anna: AA, Ben: KK.
    const deck = riggedDeck([['KS', 'KD'], ['AH', 'AD']], ['2C', '7D', '4H', '9S', '5D']);
    const h = makeHarness([deck]);
    const ids = await h.setup();
    await h.send('a', { type: 'admin:startHand' });
    await h.act('a', 'call');
    await h.act('b', 'check');
    for (let street = 0; street < 3; street++) {
      await h.act('b', 'check');
      await h.act('a', 'check');
    }
    const s = h.state('spec');
    expect(s.street).toBe('showdown');
    expect(s.lastHandLog?.winners.map((w) => w.playerId)).toEqual([ids.a]);
    expect(s.lastHandLog?.revealedHoleCards).toEqual({ [ids.a]: ['AH', 'AD'] });
    // Losers are not part of the winner map.
    expect(s.lastHandLog?.revealedHoleCards?.[ids.b]).toBeUndefined();
  });

  it('a fold-win leaks no hole cards; Show One / Show Both add exactly the shown card(s)', async () => {
    const deck = riggedDeck([['QC', 'JC'], ['9S', '9D']], ['2C', '7D', '4H', '3S', '5D']);
    const h = makeHarness([deck]);
    const ids = await h.setup();
    await h.send('a', { type: 'admin:startHand' });
    const handId = h.state('a').handId;
    await h.act('a', 'fold'); // Ben wins without showdown

    for (const viewer of ['a', 'spec']) {
      const log = h.state(viewer).lastHandLog;
      expect(log?.winners.map((w) => w.playerId)).toEqual([ids.b]);
      expect(log?.revealedHoleCards).toBeUndefined();
      const raw = JSON.stringify(log);
      expect(raw).not.toContain('QC');
      expect(raw).not.toContain('JC');
    }

    await h.send('b', { type: 'game:showCards', handId, mode: 'one', cardIndex: 1 });
    expect(h.state('spec').lastHandLog?.revealedHoleCards).toEqual({ [ids.b]: [null, 'JC'] });
    expect(JSON.stringify(h.state('a').lastHandLog)).not.toContain('QC');

    await h.send('b', { type: 'game:showCards', handId, mode: 'both' });
    expect(h.state('a').lastHandLog?.revealedHoleCards).toEqual({ [ids.b]: ['QC', 'JC'] });
  });

  it('mucking after a fold-win keeps the cards hidden', async () => {
    const deck = riggedDeck([['QC', 'JC'], ['9S', '9D']], ['2C', '7D', '4H', '3S', '5D']);
    const h = makeHarness([deck]);
    await h.setup();
    await h.send('a', { type: 'admin:startHand' });
    const handId = h.state('a').handId;
    await h.act('a', 'fold');
    await h.send('b', { type: 'game:showCards', handId, mode: 'none' });
    expect(h.state('spec').lastHandLog?.revealedHoleCards).toBeUndefined();
  });
});

describe('lastHandLog.revealedHands — every legally shown hand for the ledger', () => {
  it('showdown: winner and loser are listed with both cards and hand names; the folded hand never leaks', async () => {
    // Heads-up showdown with a third player who folds preflop.
    const deck = riggedDeck(
      [['KS', 'KD'], ['QH', 'QD'], ['AH', 'AD']],
      ['2C', '7D', '4H', '9S', '5D']
    );
    const h = makeHarness([deck]);
    const ids = await h.setup();
    await h.send('c', { type: 'seat:join', seatIndex: 2, name: 'Cleo' });
    const idC = h.playerId('c');
    await h.send('a', { type: 'admin:startHand' });
    // Find the deal: whoever holds the aces folds first chance they get is not guaranteed, so read cards per seat.
    const cardsOf = (conn: string) => h.state(conn).seats.find((s) => s?.playerId === h.playerId(conn))!.holeCards!;
    const folder = ['a', 'b', 'c'].find((conn) => h.state(conn).activeSeatIndex === h.state(conn).seats.findIndex((s) => s?.playerId === h.playerId(conn)))!;
    const folderCards = [...cardsOf(folder)];
    await h.act(folder, 'fold');
    // The two remaining players just check/call it down.
    for (let i = 0; i < 12 && h.state('spec').street !== 'showdown'; i++) {
      const s = h.state('spec');
      const active = s.seats[s.activeSeatIndex!]!;
      const conn = ['a', 'b', 'c'].find((x) => h.playerId(x) === active.playerId)!;
      await h.act(conn, active.currentBet < s.currentHighBet ? 'call' : 'check');
    }
    const s = h.state('spec');
    expect(s.street).toBe('showdown');
    const log = s.lastHandLog!;
    const folderId = h.playerId(folder);
    const shown = log.revealedHands!;
    expect(shown).toHaveLength(2);
    expect(shown.map((r) => r.seatIndex)).toEqual([...shown.map((r) => r.seatIndex)].sort((x, y) => x - y));
    for (const r of shown) {
      expect(r.playerId).not.toBe(folderId);
      expect(r.cards.every((c) => c !== null)).toBe(true);
      expect(r.handRankLabel).toBeTruthy();
      expect(r.isWinner).toBe(log.winners.some((w) => w.playerId === r.playerId));
      expect(r.cards).toEqual(cardsOf(['a', 'b', 'c'].find((x) => h.playerId(x) === r.playerId)!));
    }
    expect(shown.filter((r) => r.isWinner)).toHaveLength(1);
    // Privacy: the folded hand is in no player's view of the log.
    for (const viewer of ['a', 'b', 'c', 'spec']) {
      const raw = JSON.stringify(h.state(viewer).lastHandLog);
      for (const c of folderCards) expect(raw).not.toContain(c);
    }
    // Backwards compatible: winners keep revealedHoleCards.
    const winner = shown.find((r) => r.isWinner)!;
    expect(log.revealedHoleCards).toEqual({ [winner.playerId]: winner.cards });
    expect([ids.a, ids.b, idC]).toContain(winner.playerId);

    // The folded player may still show voluntarily in the post-hand window: exactly the shown card joins the list.
    await h.send(folder, { type: 'game:showCards', handId: log.handId, mode: 'one', cardIndex: 0 });
    const after = h.state('spec').lastHandLog!.revealedHands!;
    expect(after).toHaveLength(3);
    const voluntary = after.find((r) => r.playerId === folderId)!;
    expect(voluntary).toMatchObject({ cards: [folderCards[0], null], isWinner: false });
    expect(voluntary.handRankLabel).toBeUndefined();
    expect(JSON.stringify(h.state('a').lastHandLog)).not.toContain(folderCards[1]);
  });

  it('fold-win: nothing is listed; a loser who shows joins, a muck adds nothing', async () => {
    const deck = riggedDeck([['QC', 'JC'], ['9S', '9D']], ['2C', '7D', '4H', '3S', '5D']);
    const h = makeHarness([deck]);
    const ids = await h.setup();
    await h.send('a', { type: 'admin:startHand' });
    const handId = h.state('a').handId;
    await h.act('a', 'fold'); // Anna (9S 9D) folds, Ben wins without showdown
    expect(h.state('spec').lastHandLog?.revealedHands).toBeUndefined();

    await h.send('b', { type: 'game:showCards', handId, mode: 'none' });
    expect(h.state('spec').lastHandLog?.revealedHands).toBeUndefined();

    await h.send('a', { type: 'game:showCards', handId, mode: 'both' });
    expect(h.state('spec').lastHandLog?.revealedHands).toEqual([
      { seatIndex: 0, playerId: ids.a, playerName: 'Anna', cards: ['9S', '9D'], isWinner: false },
    ]);
    expect(JSON.stringify(h.state('spec').lastHandLog)).not.toContain('QC');

    await h.send('b', { type: 'game:showCards', handId, mode: 'one', cardIndex: 1 });
    const list = h.state('a').lastHandLog!.revealedHands!;
    expect(list.map((r) => r.playerId)).toEqual([ids.b, ids.a]); // winner first
    expect(list[0]).toMatchObject({ cards: [null, 'JC'], isWinner: true });
    expect(JSON.stringify(h.state('a').lastHandLog)).not.toContain('QC');
  });

  it('multi-way showdown: 3 players at showdown are listed (winner first), the 4th who folded never leaks', async () => {
    const deck = riggedDeck(
      [['KS', 'KD'], ['QH', 'QD'], ['JS', 'TS'], ['AH', 'AD']],
      ['2C', '7D', '4H', '9S', 'KH']
    );
    const h = makeHarness([deck]);
    await h.setup();
    await h.send('c', { type: 'seat:join', seatIndex: 2, name: 'Cleo' });
    await h.send('d', { type: 'seat:join', seatIndex: 3, name: 'Dora' });
    const conns = ['a', 'b', 'c', 'd'];
    const connOf = (playerId: string) => conns.find((x) => h.playerId(x) === playerId)!;
    const cardsOf = (conn: string) => [...h.state(conn).seats.find((s) => s?.playerId === h.playerId(conn))!.holeCards!];
    await h.send('a', { type: 'admin:startHand' });
    const s0 = h.state('spec');
    const folder = connOf(s0.seats[s0.activeSeatIndex!]!.playerId);
    const folderCards = cardsOf(folder);
    await h.act(folder, 'fold');
    for (let i = 0; i < 20 && h.state('spec').street !== 'showdown'; i++) {
      const s = h.state('spec');
      const active = s.seats[s.activeSeatIndex!]!;
      await h.act(connOf(active.playerId), active.currentBet < s.currentHighBet ? 'call' : 'check');
    }
    const log = h.state('spec').lastHandLog!;
    expect(h.state('spec').street).toBe('showdown');
    const shown = log.revealedHands!;
    expect(shown).toHaveLength(3);
    expect(shown[0]!.isWinner).toBe(true);
    expect(shown.slice(1).every((r) => !r.isWinner)).toBe(true);
    expect(shown.slice(1).map((r) => r.seatIndex)).toEqual([...shown.slice(1).map((r) => r.seatIndex)].sort((x, y) => x - y));
    for (const r of shown) {
      expect(r.cards).toEqual(cardsOf(connOf(r.playerId)));
      expect(r.handRankLabel).toBeTruthy();
    }
    expect(shown.map((r) => r.playerId)).not.toContain(h.playerId(folder));
    for (const viewer of [...conns, 'spec']) {
      const raw = JSON.stringify(h.state(viewer).lastHandLog);
      for (const c of folderCards) expect(raw).not.toContain(c);
    }
  });
});
