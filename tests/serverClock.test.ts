import { describe, expect, it } from 'vitest';
import { createServerClock } from '../src/room/serverClock';
import type { PublicTableState } from '../shared/types/protocol';

const SERVER = 1_800_000_000_000;
const state = (deadline: number | null) => ({ turnDeadlineTs: deadline, nextHandAt: null, seats: [null] }) as unknown as PublicTableState;
/** Seconds the page would show for a 20 s turn. */
const shown = (s: PublicTableState, deviceNow: number) => (s.turnDeadlineTs! - deviceNow) / 1000;

describe('deadlines on a device whose clock is wrong', () => {
  it('shows 20 seconds, no matter how far off the device is', () => {
    for (const off of [0, 7 * 60_000, -7 * 60_000]) {
      const now = SERVER + off;
      expect(shown(createServerClock().localize(state(SERVER + 20_000), SERVER, now), now)).toBe(20);
    }
  });

  it('trusts the fastest snapshot and is not moved by slow ones', () => {
    const clock = createServerClock();
    const deadline = SERVER + 20_000;
    expect(shown(clock.localize(state(deadline), SERVER, SERVER + 300), SERVER + 300)).toBe(20); // 300 ms on its way
    const fast = clock.localize(state(deadline), SERVER + 1000, SERVER + 1020);
    expect(fast.turnDeadlineTs).toBe(deadline + 20);
    expect(clock.localize(state(deadline), SERVER + 2000, SERVER + 2400).turnDeadlineTs).toBe(deadline + 20);
  });

  it('follows when the device clock is set during the game', () => {
    const clock = createServerClock();
    clock.localize(state(null), SERVER, SERVER);
    const now = SERVER + 1000 + 3_600_000;
    expect(shown(clock.localize(state(SERVER + 21_000), SERVER + 1000, now), now)).toBe(20);
  });

  it('leaves snapshots without a server time alone', () => {
    const s = state(SERVER);
    expect(createServerClock().localize(s, undefined, 0)).toBe(s);
  });
});
