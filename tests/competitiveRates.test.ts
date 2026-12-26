/** The table counts RP by the league a player sits down with (`rpRates`). */
import { expect, it, vi } from 'vitest';
import { competitiveHarness, JOIN } from './support/competitiveHarness';

it('counts by the RP a player sits down with: below the own league wins bring half', async () => {
  vi.useFakeTimers();
  const h = competitiveHarness();
  await h.connect('c');
  await h.send('c', { type: 'seat:join', seatIndex: 0, name: 'Luis', competitive: { ...JOIN, currentRp: 340 } });
  expect(h.state('c').seats[0]?.competitive?.rpRates).toEqual({ rpMultiplier: 1, lossMultiplier: 0.5 });
  h.table.dispose();
  vi.useRealTimers();
});
