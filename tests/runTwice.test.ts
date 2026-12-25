import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildRoomConfig, parseSetupFromQuery } from '../party/roomConfig';
import { halfOf } from '../party/table/runTwice';
import { replayFrames } from '../shared/replay/handReplay';
import type { CardCode } from '../shared/types/protocol';
import { winnerLine } from '../src/utils/winnerLine';
import { deckOf, openTable } from './support/guestTable';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** Seat 1 holds aces, seat 0 kings. The first board is `board`, `again` comes the second time in place of its last cards. */
function twoBoards(board: string, again: string): CardCode[] {
  const deck = deckOf(['AS AD', 'KS KD'], board);
  const cards = again.split(' ') as CardCode[];
  const rest = deck.slice(12).filter((c) => !cards.includes(c));
  // Preflop everything comes again: burn, three, burn, one, burn, one.
  return [...deck.slice(0, 12), rest.shift()!, ...cards.slice(0, 3), rest.shift()!, cards[3], rest.shift()!, cards[4], ...rest];
}
const ACES_THEN_KINGS = twoBoards('2C 3D 7H 8S TC', '4C 5D KH 9S JC');

async function allIn(options: Parameters<typeof openTable>[0] = {}) {
  const h = await openTable({ seats: 2, stack: 201, runTwice: true, decks: [ACES_THEN_KINGS], ...options });
  await h.act('allin');
  await h.act('call');
  const say = (conn: string, twice: boolean) => h.send(conn, { type: 'table:runTwice', handId: h.state().handId, twice });
  return { ...h, say };
}
const chips = (h: Awaited<ReturnType<typeof allIn>>) => h.state().seats.map((s) => s!.stack);

describe('the board comes twice', () => {
  it('is a rule of private tables only', () => {
    expect(buildRoomConfig('CLUB-ABC23', parseSetupFromQuery({ sb: '5', twice: '1' })).runTwice).toBe(true);
    expect(buildRoomConfig('CLUB-ABC23', parseSetupFromQuery({ sb: '5', vis: 'public', twice: '1' }))).not.toHaveProperty('runTwice');
  });

  it('gives each time half of every pot, an odd chip to the first', async () => {
    const pots = [{ amount: 401, eligiblePlayerIds: [] }, { amount: 30, eligiblePlayerIds: [] }];
    expect([halfOf(pots, 0), halfOf(pots, 1)].map((half) => half.map((p) => p.amount))).toEqual([[201, 15], [200, 15]]);
    const h = await allIn();
    expect(h.state().twiceOffer?.waiting).toHaveLength(2);
    await h.say('c0', true);
    expect(h.state().twiceOffer?.waiting).toHaveLength(1);
    await h.say('c1', true);
    expect(h.state().twiceOffer).toBeNull();
    await h.tick(45);
    expect(h.state().board).toEqual(['2C', '3D', '7H', '8S', 'TC']);
    expect(h.state().twice?.winners?.map((w) => w.hand)).toEqual(['One Pair']);
    expect(h.state().lastHandLog).toBeNull();
    await h.tick(3000);
    expect(h.state().board).toEqual([]);
    await h.tick(35);
    const log = h.state().lastHandLog!;
    expect(log.board).toEqual(['4C', '5D', 'KH', '9S', 'JC']);
    expect(log.twice).toEqual({ board: ['2C', '3D', '7H', '8S', 'TC'], first: [log.winners[0].playerId], second: [log.winners[1].playerId] });
    expect(log.winners.map((w) => [w.amount, w.handName])).toEqual([[201, 'One Pair'], [201, 'Three of a Kind']]);
    expect(chips(h)).toEqual([201, 201]);
    expect(winnerLine(log, null)).toMatch(/^Erst gewinnt Gast \d, dann Gast \d$/);
  });

  it('is told again in a shared hand', async () => {
    const h = await allIn();
    await h.say('c0', true);
    await h.say('c1', true);
    await h.tick(3100);
    const { replay } = await h.share(0, false);
    const frames = replayFrames(replay);
    expect(frames.map((f) => f.state.board.length)).toEqual([0, 0, 0, 3, 4, 5, 5, 0, 3, 4, 5]);
    expect(frames.at(-1)!.state.seats.filter(Boolean).map((s) => s!.stack)).toEqual([201, 201]);
  });

  it.each([['says no', 'c1'], ['does not answer', null]])('comes once when somebody %s', async (_, no) => {
    const h = await allIn();
    await h.say('c0', true);
    if (no) await h.say(no, false);
    else await h.tick(8000);
    expect(h.state().twiceOffer).toBeNull();
    await h.tick(40);
    expect(h.state().lastHandLog).not.toHaveProperty('twice');
    expect(chips(h).sort()).toEqual([0, 402]);
  });

  it('waits as long as the table is paused', async () => {
    const h = await allIn();
    await h.send('c0', { type: 'admin:pause', paused: true });
    expect(h.state().twiceOffer?.deadlineTs).toBeNull();
    await h.tick(20_000);
    expect(h.state().twiceOffer?.waiting).toHaveLength(2);
  });

  it('asks nobody when somebody in the hand has lost the connection', async () => {
    const h = await openTable({ seats: 2, runTwice: true });
    await h.act('allin');
    const [caller, other] = h.state().activeSeatIndex === 0 ? ['c0', 'c1'] : ['c1', 'c0'];
    await h.table.disconnect(other);
    await h.send(caller, { type: 'game:action', handId: h.state().handId, actionSeq: h.state().actionSeq, action: 'call' });
    expect(h.state().street).toBe('preflop');
    expect(h.state().twiceOffer ?? null).toBeNull();
  });

  it('never makes or loses a chip, whatever is agreed and however many are in', async () => {
    for (let seed = 1; seed <= 60; seed++) {
      const h = await openTable({ seats: 4, stack: 151 + seed, runTwice: true, seed });
      for (let hand = 0; hand < 4; hand++) {
        const id = h.state().handId;
        for (let i = 0; i < 40 && h.state().handId === id && !h.state().lastHandLog?.handId.startsWith(id); i++) {
          const { twiceOffer, activeSeatIndex, seats } = h.state();
          if (twiceOffer) {
            const seat = seats.find((s) => s?.playerId === twiceOffer.waiting[0])!;
            await h.send(`c${seat.seatIndex}`, { type: 'table:runTwice', handId: id, twice: h.random() < 0.85 });
          } else if (activeSeatIndex !== null) await h.act(h.random() < 0.6 ? 'allin' : 'fold');
          else await h.tick(3020);
        }
        const { seats, potTotal } = h.state();
        expect(seats.reduce((n, s) => n + (s?.stack ?? 0), potTotal)).toBe(4 * (151 + seed));
        await h.tick(120);
      }
    }
  });
});
