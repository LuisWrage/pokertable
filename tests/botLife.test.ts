/** luis 2026-12-18: bots answer emotes, greet newcomers, always throw an earned tomato, sometimes show cards. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PokerTable } from '../party/pokerTable';
import { BotSocial } from '../party/table/botSocial';
import type { TableTimings } from '../party/table/options';
import { foldWinShowKind } from '../party/botReactions';
import { createShuffledDeck } from '../shared/engine/pokerEngine';
import type { CardCode, ClientMessage, PublicTableState, ServerMessage } from '../shared/types/protocol';

const CREATE = { seats: '2', bots: '1', pw: 'x', stack: '2000', sb: '10' };

function harness(timings: Partial<TableTimings>, rng: () => number, deck: () => CardCode[] = createShuffledDeck) {
  const inbox = new Map<string, ServerMessage[]>();
  const table = new PokerTable({ roomCode: 'CLUB-LIFE', deckFactory: deck, botRng: rng,
    timings: { botThinkMs: 20, autoStartDelayMs: 100, showWindowMs: 200, showdownHoldMs: 200, runoutStepMs: 50, ...timings },
    transport: { send(id, msg) { inbox.set(id, [...(inbox.get(id) ?? []), JSON.parse(JSON.stringify(msg)) as ServerMessage]); } } });
  const h = {
    table,
    msgs: (c: string) => inbox.get(c) ?? [],
    state(c: string): PublicTableState {
      const s = h.msgs(c).filter(m => m.type === 'state:sync').at(-1);
      return (s as Extract<ServerMessage, { type: 'state:sync' }>).state;
    },
    send: (c: string, m: ClientMessage) => table.handleRaw(c, JSON.stringify(m)),
    async tick(ms: number) { await vi.advanceTimersByTimeAsync(ms); await table.idle(); },
    emotes: (c: string) => h.msgs(c).flatMap(m => (m.type === 'emoji:broadcast' ? [m] : [])),
  };
  return h;
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('bot life', () => {
  it('answers a person emote with a fitting one, at most twice, never in a chain', async () => {
    let roll = 0.99; // quiet while the table settles
    const h = harness({ botThinkMs: 60_000 }, () => roll);
    await h.table.connect('host', { ...CREATE, seats: '4', bots: '1' });
    await h.send('host', { type: 'seat:join', seatIndex: 0, name: 'Luis' });
    await h.tick(10_000);
    const before = h.emotes('host').length;
    roll = 0; // every bot wants to answer
    await h.send('host', { type: 'emoji:send', emojiId: 'laugh' });
    await h.tick(8_000);
    const replies = h.emotes('host').slice(before).filter(e => e.playerId !== h.state('host').seats[0]!.playerId);
    expect(replies.length).toBeGreaterThanOrEqual(1);
    expect(replies.length).toBeLessThanOrEqual(2);
    for (const r of replies) expect(r.emojiId).toBe('laugh');
    h.table.dispose();
  });

  it('greets a newcomer who takes over a chair at a running table, never the first person', async () => {
    const h = harness({ botThinkMs: 20 }, () => 0.99);
    const invite = vi.spyOn(BotSocial.prototype, 'inviteReplies');
    await h.table.connect('host', { ...CREATE, seats: '4', bots: '1' });
    await h.send('host', { type: 'seat:join', seatIndex: 0, name: 'Luis' });
    expect(invite.mock.calls.filter(c => c[1] === 'welcome')).toHaveLength(0); // first person, fresh table
    const play = async (until: () => boolean) => {
      for (let i = 0; i < 400 && !until(); i++) {
        const s = h.state('host');
        if (s.activeSeatIndex === 0) await h.send('host', { type: 'game:action', handId: s.handId, actionSeq: s.actionSeq, action: 'fold' });
        await h.tick(100);
      }
    };
    const first = (await h.tick(200), h.state('host').handId);
    await play(() => h.state('host').handId !== first && h.state('host').handId !== '');
    await h.table.connect('guest', { pw: 'x' });
    await h.send('guest', { type: 'seat:join', seatIndex: 2, name: 'Gast' });
    await play(() => h.state('host').seats.some(s => s?.name === 'Gast'));
    const gast = h.state('host').seats.find(s => s?.name === 'Gast')!;
    expect(gast).toBeTruthy();
    expect(invite.mock.calls.filter(c => c[1] === 'welcome').map(c => c[0])).toEqual([gast.playerId]);
    h.table.dispose();
  });

  it('a bot always throws an earned tomato at the winner, even when it would not emote', async () => {
    const top: CardCode[] = ['AS', 'KC', 'AD', 'KD', '2S', 'KH', '7D', '4H', '6H', '3S', '8D', '9C'];
    let roll = 0.65;
    const h = harness({ showdownHoldMs: 5000, botArrivalMs: 8000 }, () => roll,
      () => [...top, ...createShuffledDeck().filter(c => !top.includes(c))]);
    await h.table.connect('host', CREATE);
    await h.send('host', { type: 'seat:join', seatIndex: 0, name: 'Luis' });
    await h.tick(150);
    const s = h.state('host');
    roll = 0.99; // no reaction roll would pass
    await h.send('host', { type: 'game:action', handId: s.handId, actionSeq: s.actionSeq, action: 'allin' });
    await h.tick(4000);
    const throws = h.msgs('host').filter(m => m.type === 'table:tomatoThrown');
    expect(throws).toEqual([expect.objectContaining({ fromSeatIndex: 1, targetSeatIndex: 0 })]);
    h.table.dispose();
  });

  it('a bot that wins without a showdown sometimes shows: aces shown on a low roll, kept on a high one', async () => {
    for (const [roll, shows] of [[0, true], [0.99, false]] as const) {
      // Bot (BB) gets AS AD, the person on the button folds preflop.
      const top: CardCode[] = ['AS', '7C', 'AD', '2D'];
      const h = harness({ showWindowMs: 4000 }, () => roll, () => [...top, ...createShuffledDeck().filter(c => !top.includes(c))]);
      await h.table.connect('host', CREATE);
      await h.send('host', { type: 'seat:join', seatIndex: 0, name: 'Luis' });
      await h.tick(150);
      const s = h.state('host');
      await h.send('host', { type: 'game:action', handId: s.handId, actionSeq: s.actionSeq, action: 'fold' });
      await h.tick(3000);
      const bot = h.state('host').seats[1]!;
      expect(Boolean(bot.shownCardIndices?.length)).toBe(shows);
      if (shows) expect(bot.holeCards).toEqual(['AS', 'AD']);
      h.table.dispose();
    }
  });

  it('classifies fold-win hands from the winner own cards only', () => {
    expect(foldWinShowKind(['AS', 'AD'], [])).toBe('strong');
    expect(foldWinShowKind(['AS', 'KD'], [])).toBe('strong');
    expect(foldWinShowKind(['7C', '2D'], [])).toBe('bluff');
    expect(foldWinShowKind(['7C', '2C'], [])).toBeNull(); // suited: not shown as a bluff
    expect(foldWinShowKind(['QC', 'TD'], [])).toBeNull();
    expect(foldWinShowKind(['7C', '2D'], ['AH', 'KS', '9D'])).toBe('bluff');
    expect(foldWinShowKind(['9C', '9D'], ['9H', 'KS', '3D'])).toBe('strong');
    expect(foldWinShowKind(['KC', 'QD'], ['KH', '8S', '3D'])).toBeNull();
  });
});
