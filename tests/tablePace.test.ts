import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildRoomConfig, parseSetupFromQuery } from '../party/roomConfig';
import { FAST_TIMINGS, DEFAULT_TIMINGS } from '../party/table/options';
import { PokerTable } from '../party/pokerTable';
import type { ClientMessage } from '../shared/types/protocol';

/** Two people at a table with the real pauses; the first is the host. */
async function table(setup: { fastPace?: boolean; visibility?: 'public' } = {}) {
  const t = new PokerTable({ roomCode: 'CLUB-PACE2', transport: { send: () => {} } });
  await t.configure({ smallBlind: 5, bigBlind: 10, startingStack: 1000, maxSeats: 2, ...setup });
  for (const [i, c] of ['host', 'guest'].entries()) {
    await t.connect(c);
    await t.handleMessage(c, { type: 'seat:join', seatIndex: i, name: c });
  }
  const send = (c: string, m: ClientMessage) => t.handleMessage(c, m);
  /** Ends a hand by a fold and says how long the result stays. */
  const pause = async () => {
    const s = t.debugServerState();
    await send(s.activeSeatIndex === 0 ? 'host' : 'guest', { type: 'game:action', handId: s.handId, actionSeq: s.actionSeq, action: 'fold' });
    return t.debugServerState().nextHandAt! - Date.now();
  };
  return { t, send, pause };
}

describe('"Kurze Pausen" at a private table', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('shortens the pause after a hand', async () => {
    const slow = await table();
    await slow.send('host', { type: 'admin:startHand' });
    expect(await slow.pause()).toBe(DEFAULT_TIMINGS.showWindowMs);
    const fast = await table({ fastPace: true });
    await fast.send('host', { type: 'admin:startHand' });
    expect(await fast.pause()).toBe(FAST_TIMINGS.showWindowMs);
  });

  it('can be switched by the host while people play, and by nobody else', async () => {
    const { t, send, pause } = await table();
    await send('host', { type: 'admin:startHand' });
    await send('guest', { type: 'admin:setPace', fast: true });
    expect(t.debugServerState().config.fastPace).toBeUndefined();
    await send('host', { type: 'admin:setPace', fast: true });
    expect(t.debugServerState().config.fastPace).toBe(true);
    expect(await pause()).toBe(FAST_TIMINGS.showWindowMs);
    await send('host', { type: 'admin:setPace', fast: false });
    expect(t.debugServerState().config.fastPace).toBeUndefined();
  });

  it('does not exist at a public table', async () => {
    const setup = parseSetupFromQuery({ sb: '5', bb: '10', fast: '1' })!;
    expect(buildRoomConfig('CLUB-PACE2', setup).fastPace).toBe(true);
    expect(buildRoomConfig('CLUB-PACE2', { ...setup, visibility: 'public' }).fastPace).toBeUndefined();
    const { t, send } = await table({ visibility: 'public' });
    await send('host', { type: 'admin:setPace', fast: true });
    expect(t.debugServerState().config.fastPace).toBeUndefined();
  });
});
