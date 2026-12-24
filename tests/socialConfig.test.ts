import { describe, expect, it } from 'vitest';
import { catalog, daily, products, validateCatalog, weekPass } from '../shared/config/catalog.config';
import { balancing, inventoryWeights, validateBalancing } from '../party/config/balancing.config';

describe('versioned catalog proposal', () => {
  it('pins the starter roster, EUR prices and exclusive sources', () => {
    validateCatalog();
    const ids = (prefix: string, names: string) => names.split(' ').map(s => prefix + '_' + s);
    const expected = [
      ...ids('emote', 'nod gg sweat think tea_sip fox_smirk fan_hide crane_clap storm_cloud lantern_glow koi_splash cat_wave'),
      ...ids('throw', 'paper_plane tomato sakura shuriken_foam gold_coin sushi'),
      ...ids('deck', 'indigo_wave kintsugi washi_minimal'), ...ids('frame', 'bamboo indigo_ink weekpass_gold'),
      'bg_kyoto_night', ...ids('badge', 'origami tea_master'), ...ids('title', 'quiet_shark night_owl'),
    ];
    expect(catalog.slice(0, 29).map(i => i.id)).toEqual(expected);
    expect(catalog.slice(0, 29).map(i => i.priceCents)).toEqual([
      0, 0, 0, 0, ...Array(8).fill(30), 0, 0, 49, 49, null, null, 99, 149, 99, 79, 99, null, 129, 49, 49, 49, 49,
    ]);
    expect(catalog.slice(29, 34).every(i => i.priceCents === null)).toBe(true);
    // Sold alone only from 0,99 EUR (Stripe charges EUR from 0,50 only); smaller pieces come in sets, packs or the pass.
    expect(products.every(p => p.priceCents >= 99)).toBe(true);
    expect(products.filter(p => p.sku.startsWith('bundle_'))).toHaveLength(6);
    expect(new Set(products.map(p => p.sku)).size).toBe(products.length);
    expect(weekPass).toMatchObject({ priceCents: 99, durationHours: 168, autoRenew: false });
    expect(daily.slots).toBe(3);
    expect(new Set(daily.eligible).size).toBe(8);
  });
  it('detects duplicates, missing rewards and mispriced items', () => {
    expect(() => validateCatalog([...catalog, catalog[0]])).toThrow(/Duplicate/);
    expect(() => validateCatalog(catalog.filter(i => i.id !== 'badge_pass_28'))).toThrow(/Missing/);
    expect(() => validateCatalog([{ ...catalog[0], priceCents: 1 }, ...catalog.slice(1)])).toThrow(/Invalid/);
  });
});
describe('server-only balancing', () => {
  it('validates distributions and exact thresholds', () => {
    validateBalancing();
    const { reactions: r, publicTable: t, stacks: s } = balancing;
    expect([r.smallBelowBB, r.bigFromBB, r.losingEquityAbovePct]).toEqual([15, 25, 70]);
    expect([s.startBB, s.refillBelowBB, s.freeBusts, s.delaySeconds, s.returnWindowMinutes]).toEqual([100, 20, 3, 30, 30]);
    expect(t.target / t.seats).toBeLessThan(t.openAtPct / 100);
    expect(() => validateBalancing(JSON.parse(JSON.stringify(balancing).replace('"nit":20', '"nit":102')))).toThrow();
  });
  it.each(['lower', 'upper', 'base'] as const)('normalizes %s inventory', band => {
    const weights = inventoryWeights(band);
    expect(Object.values(weights).reduce((a, b) => a + b, 0)).toBeCloseTo(100);
    expect(weights.pass).toBe({ lower: 8, upper: 16, base: 10 }[band]);
  });
});
