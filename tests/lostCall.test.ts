import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LostCall } from '../shared/replay/lostCall';
import type { CardCode } from '../shared/types/protocol';
import { callTip } from '../src/replay/callTip';
import { deckOf, openTable } from './support/guestTable';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

type Table = Awaited<ReturnType<typeof openTable>>;
const lastOf = async (h: Table, seat: number) => {
  await h.send(`c${seat}`, { type: 'hand:list' });
  return h.of(`c${seat}`, 'hand:list').at(-1)!.hands[0];
};
/** Two players; seat 0 has the button and the small blind, `cards` are seat 1's and seat 0's. */
const headsUp = (mine: string, theirs: string, board: string) => openTable({ seats: 2, decks: [deckOf([theirs, mine], board)] });

describe('a lost call', () => {
  it('is told to the one who called, with the cards of that moment and the price', async () => {
    const h = await headsUp('AS KS', 'QC QD', '2S 5S 8D 9H 3C');
    await h.act('call');
    await h.act('check');
    // Flop: 20 in the middle, seat 1 bets 60, a call has to win 60 of 140.
    await h.act('bet', 60);
    await h.act('call');
    while (h.state().activeSeatIndex !== null && h.state().street !== 'showdown') await h.act('check');
    const { lostCall } = await lastOf(h, 0);
    expect(lostCall).toEqual({ hole: ['AS', 'KS'], board: ['2S', '5S', '8D'], others: [{ name: 'Gast 1', hole: ['QC', 'QD'] }], need: expect.closeTo(42.86, 1) });
    expect(callTip(lostCall!)).toEqual({ title: 'Ja, dein Call war richtig.', text: 'Gegen die Karten von Gast 1 gewinnst du von dort aus 55 von 100 Mal. Für diesen Preis reichen schon 43.' });
    expect(await lastOf(h, 1)).not.toHaveProperty('lostCall');
  });

  it('is only one for whoever stayed to the end and did not raise', async () => {
    const h = await headsUp('AS KS', 'QC QD', '2S 5S 8D 9H 3C');
    await h.act('call');
    await h.act('check');
    await h.act('bet', 60);
    await h.act('call');
    await h.act('bet', 40);
    await h.act('fold');
    expect(await lastOf(h, 0)).not.toHaveProperty('lostCall');
    const raised = await headsUp('AS KS', 'QC QD', '2S 5S 8D 9H 3C');
    await raised.act('allin');
    await raised.act('call');
    await raised.tick(60);
    expect(await lastOf(raised, 0)).not.toHaveProperty('lostCall');
  });
});

describe('the answer', () => {
  const call = (o: { hole: string; board: string; other: string; need: number }): LostCall => {
    const split = (s: string) => (s ? s.split(' ') : []) as CardCode[];
    return { hole: split(o.hole), board: split(o.board), others: [{ name: 'Mina', hole: split(o.other) }], need: o.need };
  };

  it('before the flop is about the known one: aces lose to kings 18 times in a hundred', () => {
    const { title, text } = callTip(call({ hole: 'KS KD', board: '', other: 'AS AD', need: 48 }));
    expect(title).toBe('Nein, der Call war zu teuer.');
    expect(Number(/(\d+) von 100 Mal/.exec(text)![1])).toBeGreaterThanOrEqual(16);
    expect(Number(/(\d+) von 100 Mal/.exec(text)![1])).toBeLessThanOrEqual(20);
  });

  it('on the river is about the hands somebody bets like that, not about the one that won', () => {
    const river = { hole: 'AS KD', board: 'AD 9C 6H 4S 2C', other: '9S 9D' };
    expect(callTip(call({ ...river, need: 20 }))).toEqual({ title: 'Ja, dein Call war richtig.', text: expect.stringMatching(/^Wer so wenig setzt, hat oft nur irgendein Paar\. Davon schlägst du \d+ von 100 Händen, für diesen Preis reichen schon 20\.$/) });
    expect(callTip(call({ ...river, hole: '6S 5D', need: 40 })).title).toBe('Nein, der Call war zu teuer.');
  });

  it('leaves a pair out that lies on the board for everybody', () => {
    const { text } = callTip(call({ hole: 'AS 2D', board: 'KD KC 9H 7S 4C', other: '9S 9D', need: 20 }));
    expect(text).toContain('schlägst du 0 von 100');
  });

  it('dares no verdict when chance and price are about the same', () => {
    expect(callTip(call({ hole: 'AS KS', board: '2S 5S 8D', other: 'QC QD', need: 55 })).title).toBe('Das war ganz knapp.');
  });
});
