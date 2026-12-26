/** New chips for Ranking Points: what they cost, who gets them for free, and how the lobby pays. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_PROGRESS, progressView } from '../shared/challenges/seasonProgress';
import { calculateSessionRpDelta } from '../shared/competitive/competitiveEngine';
import { refillBooking, refillOffer, refillPrice } from '../shared/competitive/refill';
import { COMPETITIVE_TIERS, getTier } from '../shared/competitive/tiers';
import { createDefaultProfile } from '../src/competitive/profileStore';
import { payForChips } from '../src/hooks/useChipRefill';
import { readProfile, updateProfile } from '../src/hooks/useCompetitiveProfile';
import type { ServerAnswer } from '../src/utils/ownServer';

const NOW = Date.UTC(2026, 11, 28, 19);
const HOUR = 3_600_000;
const have = { rp: 340, bankroll: 0, refillsToday: 0, lastDailyReloadAt: null };

describe('what new chips cost', () => {
  it('always less than losing them did, and more with every refill of the day', () => {
    for (const t of COMPETITIVE_TIERS) {
      const lost = -calculateSessionRpDelta(-t.maxBuyIn, t.bigBlind, t);
      expect(refillPrice(t.id, 0) / lost).toBeGreaterThan(0.35);
      expect(refillPrice(t.id, 0) / lost).toBeLessThan(0.45);
    }
    expect([0, 1, 2].map((n) => refillPrice('basalt', n))).toEqual([10, 20, 30]);
  });

  it('is offered for the largest buy-in of the tier while the RP keep the tier open', () => {
    expect(refillOffer(getTier('aizome'), have, NOW)).toEqual({ kind: 'paid', price: 20, chips: 5000 });
    expect(refillOffer(getTier('aizome'), { ...have, rp: 319 }, NOW)).toEqual({ kind: 'short', price: 20, needRp: 320 });
    expect(refillOffer(getTier('basalt'), { ...have, rp: 10 }, NOW)).toEqual({ kind: 'paid', price: 10, chips: 2000 });
  });

  it('is free once in 24 hours for whoever has too few RP and no chips for the lowest tier', () => {
    const poor = { ...have, rp: 9 };
    expect(refillOffer(getTier('basalt'), poor, NOW)).toEqual({ kind: 'free', price: 10, waitMs: 0 });
    expect(refillOffer(getTier('basalt'), { ...poor, lastDailyReloadAt: NOW - 23 * HOUR }, NOW)).toEqual({ kind: 'free', price: 10, waitMs: HOUR });
    expect(refillOffer(getTier('basalt'), { ...poor, bankroll: 1200 }, NOW).kind).toBe('short');
    expect(refillOffer(getTier('basalt'), { ...have, rp: 15, refillsToday: 1 }, NOW).kind).toBe('free');
  });
});

describe('paying in the lobby', () => {
  const start = () => updateProfile(() => ({ ...createDefaultProfile('Mina'), rp: 340, bankroll: 50 }));
  const view = (booked: string[], rp: number): ServerAnswer => ({ kind: 'ok', body: progressView({ ...EMPTY_PROGRESS, booked }, rp, 'S1', Date.now()) });
  const ask = (...answers: Array<(id: string) => ServerAnswer>) =>
    vi.fn(async (_path: string, q?: { body?: unknown }) => answers.shift()!((q?.body as { id: string } | undefined)?.id ?? ''));
  afterEach(() => updateProfile(() => createDefaultProfile()));

  it('puts the chips there when the account has paid', async () => {
    start();
    expect(await payForChips('basalt', 10, ask((id) => view([refillBooking(id)], 330)))).toBeNull();
    expect(readProfile()).toMatchObject({ rp: 330, bankroll: 2000, openRefills: [] });
  });

  it('sends the same id again after a lost answer', async () => {
    start();
    const server = ask(() => ({ kind: 'unreachable' }), (id) => view([refillBooking(id)], 330));
    expect(await payForChips('basalt', 10, server)).toBe('silent');
    expect(readProfile().bankroll).toBe(50);
    expect(await payForChips('basalt', 10, server)).toBeNull();
    expect(server.mock.calls[1][1]).toEqual(server.mock.calls[0][1]);
    expect(readProfile()).toMatchObject({ rp: 330, bankroll: 2000 });
  });

  it('takes over the real RP after a refusal and hands out nothing', async () => {
    start();
    expect(await payForChips('basalt', 10, ask(() => ({ kind: 'refused', status: 409 }), () => view([], 4)))).toBe('changed');
    expect(readProfile()).toMatchObject({ rp: 4, bankroll: 50, openRefills: [] });
  });
});
