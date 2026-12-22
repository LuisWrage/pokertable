import { expect, it } from 'vitest';
import { simulateDrift, type Variant } from '../party/rating/drift';

/**
 * Opt-in follow-up study for variant C (stays simulation-only, nothing is activated):
 *   RATING_C=1 npx vitest run tests/ratingDriftSymmetric.sim.test.ts --silent=false
 * Several seeds, identical players (skillSd 0), a short season and a 10 % exit stress, C against the reference run.
 */
it.skipIf(!process.env.RATING_C)('variant C across seeds and stress cases', () => {
  const rows: string[] = [];
  const cases: Array<[string, Record<string, number>]> = [
    ['default', {}], ['short season', { handsPerTable: 300 }], ['identical players', { skillSd: 0 }], ['10% exits', { exitPct: 0.1 }],
  ];
  for (const [label, opts] of cases) for (const seed of [20270101, 7, 4242]) for (const v of ['baseline', 'symmetric'] as Variant[]) {
    const r = simulateDrift({ seed, ...opts }, v);
    expect(r.chipBalance).toBe(0);
    rows.push([label, seed, v, r.driftPoints.toFixed(4), (r.resetDrift ?? NaN).toFixed(6), r.sdPoints.toFixed(2),
      r.skillCorrelation === null ? '-' : r.skillCorrelation.toFixed(4), r.maxOutlier.points.toFixed(1)].join(' | '));
  }
  console.log('case | seed | variant | drift | after reset | SD | corr | max outlier\n' + rows.join('\n'));
}, 900_000);
