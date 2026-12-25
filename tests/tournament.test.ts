import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildRoomConfig, parseSetupFromQuery } from '../party/roomConfig';
import { LEVELS } from '../shared/tournament/rules';
import type { CardCode, ServerMessage } from '../shared/types/protocol';
import { deckOf, openTable } from './support/guestTable';

const MINUTE = 60_000;
const open = (decks: CardCode[][] = []) => openTable({ seats: 3, decks, tournamentMin: 3 });
const allIn = async (h: Awaited<ReturnType<typeof open>>) => {
  for (let i = 0; i < 6 && h.state().activeSeatIndex !== null; i++) await h.act('allin');
};
const errors = (h: Awaited<ReturnType<typeof open>>, conn: string) => h.of(conn, 'error').map((m: Extract<ServerMessage, { type: 'error' }>) => m.code);

describe('a tournament at a private table', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('has rules of its own, and only at a private table', () => {
    const setup = parseSetupFromQuery({ sb: '50', bb: '100', stack: '99', turnier: '5' })!;
    expect(buildRoomConfig('CLUB-TURN2', setup)).toMatchObject({ smallBlind: 10, bigBlind: 20, startingStack: 1500, tournament: { levelMin: 5 } });
    expect(buildRoomConfig('CLUB-TURN2', { ...setup, tournamentMin: 4 }).tournament).toBeUndefined();
    expect(buildRoomConfig('CLUB-TURN2', { ...setup, visibility: 'public' }).tournament).toBeUndefined();
  });

  it('raises the blinds by the clock, between two hands, and waits for a break', async () => {
    const h = await open();
    expect(h.state()).toMatchObject({ config: { smallBlind: 10, bigBlind: 20 }, tournament: { level: 0, field: 3, over: false } });
    await h.tick(2 * MINUTE);
    await h.send('c0', { type: 'admin:pause', paused: true });
    expect(h.state().tournament!.nextLevelAt).toBeNull();
    await h.tick(10 * MINUTE);
    await h.send('c0', { type: 'admin:pause', paused: false });
    const left = h.state().tournament!.nextLevelAt! - Date.now();
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThanOrEqual(MINUTE);
    while (h.state().tournament!.level === 0) {
      expect(h.state().config.bigBlind).toBe(20);
      await h.tick(5_000);
    }
    expect(h.state().config).toMatchObject({ smallBlind: LEVELS[1][0], bigBlind: LEVELS[1][1] });
  });

  it('gives places, names the winner and deals no more', async () => {
    // Everybody all-in with the same chips: aces win, the other two are out in one hand.
    const h = await open([deckOf(['AS AH', 'KS KH', 'QS QH'], '2C 7D 9H 3S 4C')]);
    await allIn(h);
    await h.tick(2_000);
    const t = h.state().tournament!;
    expect(t.over).toBe(true);
    expect(t.places.map((p) => p.place)).toEqual([1, 2, 3]);
    expect(h.state().seats.find((s) => s?.playerId === t.places[0].playerId)!.stack).toBe(4500);
    const { handId } = h.state();
    await h.send('c0', { type: 'admin:startHand' });
    await h.tick(MINUTE);
    expect(h.state().handId).toBe(handId);
    expect(h.state().street).toBe('waiting');
  });

  it('lets nobody join, buy in or touch the blinds once it has begun', async () => {
    const h = await open();
    await h.send('c2', { type: 'seat:leave' });
    await h.send('watcher', { type: 'seat:join', seatIndex: 2, name: 'Spät' });
    expect(errors(h, 'watcher')).toContain('TOURNAMENT_BEGUN');
    await h.send('c2', { type: 'seat:join', seatIndex: 2, name: 'Gast 2' });
    expect(errors(h, 'c2')).toContain('TOURNAMENT_BEGUN');
    await h.send('c1', { type: 'game:requestRebuy', amount: 1500 });
    expect(h.state().pendingRebuys).toEqual([]);
    await h.send('c0', { type: 'admin:updateBlinds', smallBlind: 1, bigBlind: 2 });
    expect(errors(h, 'c0')).toContain('TOURNAMENT_RULES');
  });

  it('places whoever gets up behind everybody who still plays', async () => {
    const h = await open();
    await h.send('c1', { type: 'seat:leave' });
    expect(h.state().tournament!.places).toMatchObject([{ name: 'Gast 1', place: 3 }]);
    await h.send('c0', { type: 'seat:leave' });
    expect(h.state().tournament).toMatchObject({ over: true, places: [{ name: 'Gast 2', place: 1 }, { name: 'Gast 0', place: 2 }, { name: 'Gast 1', place: 3 }] });
  });

  it('plays on without somebody who is away: they pay their blinds and nobody waits for them', async () => {
    const h = await open();
    await h.table.disconnect('c1');
    const from = Date.now();
    let paid = false;
    for (let hands = 0, last = ''; hands < 4; ) {
      const s = h.state();
      if (s.handId !== last) { last = s.handId; hands += 1; }
      paid ||= !s.seats[1]!.isConnected && s.seats[1]!.totalCommitted === 20;
      if (s.activeSeatIndex === 0 || s.activeSeatIndex === 2) await h.act('fold');
      else await h.tick(500);
    }
    expect(paid).toBe(true);
    expect(Date.now() - from).toBeLessThan(20_000);
    expect(h.state().seats.reduce((n, s) => n + (s ? s.stack + s.totalCommitted : 0), 0)).toBe(4500);
  });
});
