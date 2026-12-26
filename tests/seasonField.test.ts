import { describe, expect, it } from 'vitest';
import { isBotName, MAX_BOT_NAME_LENGTH, REGULARS } from '../party/botNames';
import { seasonAt } from '../shared/competitive/season';
import { FIELD_STEP_MS, SEASON_CAST, seasonFieldAt } from '../shared/competitive/seasonField';
import { buildSeasonLeaderboard } from '../shared/competitive/seasonLeaderboard';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 22, 20);
const CHALLENGES_FROM = Date.UTC(2026, 11, 23, 23);
const MILDER_LOSSES_FROM = Date.UTC(2026, 11, 24, 23);
const EASIER_BRONZE_FROM = Date.UTC(2026, 11, 26, 23);

describe('simulated season field', () => {
  it('uses names that also sit at the tables, each once', () => {
    expect(new Set(SEASON_CAST.map((n) => n.toLowerCase())).size).toBe(SEASON_CAST.length);
    for (const n of SEASON_CAST) expect(isBotName(n) && n.length <= MAX_BOT_NAME_LENGTH, n).toBe(true);
    const regulars = SEASON_CAST.filter((n) => REGULARS.includes(n)).length;
    expect(regulars).toBeGreaterThan(80);
    // Never exactly the table regulars: the list in the client must not read as a list of who is simulated.
    expect(SEASON_CAST.length - regulars).toBeGreaterThan(40);
  });

  it('is the same on every device and follows the clock', () => {
    const a = seasonFieldAt(NOW);
    seasonFieldAt(NOW + 3 * DAY);
    expect(seasonFieldAt(NOW)).toEqual(a);
    expect(seasonFieldAt(NOW + DAY)).not.toEqual(a);
    const order = (t: number) => buildSeasonLeaderboard(null, seasonFieldAt(t)).map((r) => r.name).join();
    expect(order(NOW + 2 * 60 * 60 * 1000)).not.toBe(order(NOW));
  });

  it('a later moment never rewrites an earlier one: hands only grow', () => {
    const before = new Map(seasonFieldAt(NOW).map((p) => [p.name, p.hands]));
    const after = new Map(seasonFieldAt(NOW + FIELD_STEP_MS * 30).map((p) => [p.name, p.hands]));
    for (const [name, hands] of before) expect(after.get(name)!).toBeGreaterThanOrEqual(hands);
  });

  it('looks like a season: broad base, thin top, winners and losers, RP the rules allow', () => {
    const rows = buildSeasonLeaderboard(null, seasonFieldAt(NOW));
    const league = (id: string) => rows.filter((r) => r.rank.id === id).length;
    expect(league('bronze')).toBeGreaterThan(league('silber'));
    expect(league('silber')).toBeGreaterThan(league('gold'));
    expect(league('gold')).toBeGreaterThan(league('platin') + league('diamant') + league('meister'));
    expect(rows.filter((r) => r.netBb < 0).length / rows.length).toBeGreaterThan(0.25);
    for (const r of rows) {
      expect(r.rp).toBeGreaterThanOrEqual(0);
      expect(r.hands).toBeGreaterThanOrEqual(18);
      // Over many hands nobody wins or loses more than a very good or very bad player can.
      if (r.hands > 4000) expect(Math.abs(r.netBb) / (r.hands / 100), r.name).toBeLessThan(35);
    }
    expect(rows.some((r) => (r.moved ?? 0) > 0) && rows.some((r) => (r.moved ?? 0) < 0)).toBe(true);
  });

  it('keeps its shape once challenges pay RP as well', () => {
    const rows = buildSeasonLeaderboard(null, seasonFieldAt(seasonAt(NOW).endMs - 1));
    const league = (id: string) => rows.filter((r) => r.rank.id === id).length;
    expect(league('platin') + league('diamant') + league('meister')).toBeLessThan(rows.length / 3);
    // Bronze is the league to grow out of: after the eight months of season 1 some are left in it, and Gold holds the most.
    expect(league('bronze')).toBeGreaterThan(rows.length / 10);
    expect(league('gold')).toBeGreaterThan(league('platin'));
    expect(league('platin')).toBeGreaterThan(league('diamant'));
    // Neither the challenges nor new rates make anybody jump: they start with the hands of that evening.
    const sum = (t: number) => seasonFieldAt(t).reduce((n, p) => n + p.rp, 0);
    for (const from of [CHALLENGES_FROM, MILDER_LOSSES_FROM, EASIER_BRONZE_FROM]) {
      expect(Math.abs(sum(from + FIELD_STEP_MS) - sum(from - FIELD_STEP_MS))).toBeLessThan(200);
    }
  });

  it('starts again with every season', () => {
    const next = seasonAt(NOW).endMs;
    expect(seasonFieldAt(next + FIELD_STEP_MS)).toEqual([]);
    const week = seasonFieldAt(next + 7 * DAY);
    expect(week.length).toBeGreaterThan(40);
    expect(Math.max(...week.map((p) => p.hands))).toBeLessThan(1500);
    expect(week.every((p) => p.id.startsWith('s2-'))).toBe(true);
  });
});
