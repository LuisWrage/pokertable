import { describe, expect, it } from 'vitest';
import { DEFAULT_DRIFT, simulateDrift } from '../party/rating/drift';

// Small population for speed; the default (documented) run is pinned separately below.
const small = { players: 120, tables: 15, handsPerTable: 800, checkpoints: 4 };

describe('draft-tanh-v1 drift simulation (local, seeded)', () => {
  it('is deterministic for a seed and changes with the seed', () => {
    const a = simulateDrift({ ...small, seed: 11 });
    expect(simulateDrift({ ...small, seed: 11 })).toEqual(a);
    expect(simulateDrift({ ...small, seed: 12 }).driftPoints).not.toBe(a.driftPoints);
    expect(a.chipBalance).toBe(0); // the hand model is exactly zero-sum in chips
    expect(a.checkpoints).toHaveLength(4);
  });

  it('stays within justified bounds', () => {
    for (const seed of [1, 2, 3]) {
      const r = simulateDrift({ ...small, seed });
      const perHand = r.driftPoints / (r.playerHands / r.options.players);
      // The formula is not zero-sum: tanh saturates for the single big winner while the losers sit in its linear
      // range, so the mean deflates. Measured ~ -0.009 to -0.011 points per player-hand; guard twice that.
      expect(perHand).toBeLessThan(0);
      expect(perHand).toBeGreaterThan(-0.02);
      // Mean drift must be monotone (systematic, not noise) across checkpoints.
      const means = r.checkpoints.map(c => c.meanMilli);
      expect([...means].sort((x, y) => y - x)).toEqual(means);
      // Hidden skill must dominate the ranking; spread and outliers stay far below the 1800 K-switch.
      expect(r.skillCorrelation!).toBeGreaterThan(0.7);
      expect(r.sdPoints).toBeLessThan(60);
      expect(Math.abs(r.maxOutlier.points - 1200)).toBeLessThan(200);
    }
    // Without skill differences the spread is pure noise and markedly smaller than with skill.
    const flat = simulateDrift({ ...small, seed: 1, skillSd: 0 });
    const skilled = simulateDrift({ ...small, seed: 1 });
    expect(flat.skillCorrelation).toBeNull();
    expect(flat.sdPoints).toBeLessThan(skilled.sdPoints);
    expect(flat.sdPoints).toBeLessThan(25);
  });

  it('reproduces the numbers documented in docs/rating-drift-2B.md', () => {
    const r = simulateDrift();
    expect(r.options).toEqual(DEFAULT_DRIFT);
    expect(r.tableHands).toBe(45_000);
    expect(r.playerHands).toBe(270_000);
    expect(r.exits).toBe(5345);
    expect(r.driftPoints).toBeCloseTo(-10.1765, 4);
    expect(r.sdPoints).toBeCloseTo(27.081, 3);
    expect(r.maxOutlier).toMatchObject({ playerId: 'h0090', points: 1113.783 });
    expect(r.skillCorrelation!).toBeCloseTo(0.8688, 4);
  });
});
