import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseClientMessage } from '../party/clientMessages';
import { deckOf, openTable } from './support/guestTable';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

type Table = Awaited<ReturnType<typeof openTable>>;
const evening = (h: Table) => h.of('watcher', 'state:sync').at(-1)!.state.evening;
const checkDown = async (h: Table) => {
  while (h.state().activeSeatIndex !== null) {
    const s = h.state();
    await h.act(s.currentHighBet > s.seats[s.activeSeatIndex!]!.currentBet ? 'call' : 'check');
  }
};

describe('a private evening', () => {
  it('remembers its best hand with the five cards that won, and how many hands it had', async () => {
    const h = await openTable({ decks: [deckOf(['AS AD', '7C 2D', 'KS QD'], 'AH 4S 4H 9C JD')] });
    await checkDown(h);
    expect(evening(h)).toMatchObject({ hands: 1, bluff: null, best: { chips: 30, hand: 'Full House' } });
    expect([...evening(h)!.best!.cards].sort()).toEqual(['4H', '4S', 'AD', 'AH', 'AS']);
    await h.tick(200);
    const { activeSeatIndex } = h.state();
    expect(activeSeatIndex).not.toBeNull();
    await h.act('fold');
    await h.act('fold');
    expect(evening(h)).toMatchObject({ hands: 2, best: { hand: 'Full House' } });
  });

  it('knows a bluff only once both cards lie open', async () => {
    const h = await openTable({ decks: [deckOf(['KS QD', '7C 2D', 'AS JD'], '3H 4S 9H TC 5D')] });
    await h.act('call');
    await h.act('call');
    await h.act('check');
    const bluffer = h.state().activeSeatIndex!;
    await h.act('bet', 40);
    await h.act('fold');
    await h.act('fold');
    expect(evening(h)).toMatchObject({ bluff: null, best: { chips: 70, cards: [] } });
    const { handId } = h.state();
    await h.send(`c${bluffer}`, { type: 'game:showCards', handId, mode: 'one', cardIndex: 0 });
    expect(evening(h)!.bluff).toBeNull();
    await h.send(`c${bluffer}`, { type: 'game:showCards', handId, mode: 'both' });
    expect(evening(h)!.bluff).toMatchObject({ chips: 70, name: `Gast ${bluffer}` });
    expect(evening(h)!.bluff!.cards).toHaveLength(2);
  });

  it('asks everybody over to the next table, the first one that opens, for players of the evening only', async () => {
    const h = await openTable({ seats: 2 });
    const next = { type: 'evening:next', code: 'CLUB-NEXT2' } as const;
    await h.act('fold');
    await h.send('watcher', next);
    expect(evening(h)!.next).toBeUndefined();
    await h.send('c1', { type: 'seat:leave' });
    await h.tick(200);
    await h.send('c1', next);
    expect(evening(h)!.next).toEqual({ code: 'CLUB-NEXT2', name: 'Gast 1' });
    await h.send('c0', { ...next, code: 'CLUB-LATE2' });
    expect(evening(h)!.next!.code).toBe('CLUB-NEXT2');
  });

  it('takes nothing but the code of a table', () => {
    const answer = (code: unknown) => parseClientMessage(JSON.stringify({ type: 'evening:next', code })).ok;
    expect(answer('CLUB-ABC23')).toBe(true);
    for (const bad of ['https://evil.example', 'CLUB-abc', 'COMP-XXXXX', 5, undefined]) expect(answer(bad)).toBe(false);
  });
});
