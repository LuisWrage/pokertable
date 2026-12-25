import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sanitizeStateForPlayer } from '../shared/engine/pokerEngine';
import { openTable } from './support/guestTable';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const more = (h: Awaited<ReturnType<typeof openTable>>, conn = `c${h.state().activeSeatIndex}`) => h.send(conn, { type: 'game:moreTime', handId: h.state().handId });
const left = (h: Awaited<ReturnType<typeof openTable>>) => Math.round((h.state().turnDeadlineTs! - Date.now()) / 1000);

describe('the time reserve', () => {
  it('adds half a minute to the turn, once per visit', async () => {
    const h = await openTable();
    const seat = h.state().activeSeatIndex!;
    await h.tick(20_000);
    await more(h);
    expect([left(h), h.state().turnTotalSec]).toEqual([35, 35]);
    await more(h);
    expect(left(h)).toBe(35);
    await h.tick(34_000);
    expect(h.state().activeSeatIndex).toBe(seat);
    await h.tick(1_100);
    expect(h.state().activeSeatIndex).not.toBe(seat);
    expect([left(h), h.state().turnTotalSec]).toEqual([25, undefined]);
  });

  it('belongs to whoever is on turn and is nobody else’s business', async () => {
    const h = await openTable();
    const seat = h.state().activeSeatIndex!;
    await more(h, `c${(seat + 1) % 3}`);
    expect(left(h)).toBe(25);
    await more(h);
    const other = h.state().seats[(seat + 1) % 3]!.playerId;
    expect(sanitizeStateForPlayer(h.state(), other).seats[seat]).not.toHaveProperty('reserveUsed');
    expect(sanitizeStateForPlayer(h.state(), h.state().seats[seat]!.playerId).seats[seat]!.reserveUsed).toBe(true);
  });

  it('is not lost to a break', async () => {
    const h = await openTable();
    await more(h);
    await h.send('c0', { type: 'admin:pause', paused: true });
    await h.send('c0', { type: 'admin:pause', paused: false });
    expect(left(h)).toBe(55);
  });
});
