import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PokerTable } from '../party/pokerTable';
import { createCasualEconomyAdapter } from '../src/engine/economyHooks';
import { createShuffledDeck } from '../src/engine/pokerEngine';
import type { CardCode, ClientMessage, PlayerActionType, PublicTableState, ServerMessage } from '../src/types/protocol';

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
