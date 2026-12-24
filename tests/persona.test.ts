import { describe, expect, it } from 'vitest';
import { REGULARS, ROSTER } from '../party/botNames';
import { answersRequestAt, careerOf, nextAround, presenceOf, rankPointsAbove, rankPointsOf, styleOf, turnFor } from '../party/social/persona';
import { RegularLeases } from '../party/matchmaking/regularLeases';
import { getRankForRp, getTier } from '../shared/competitive/tiers';
import { SEASON_CAST, seasonFieldAt } from '../shared/competitive/seasonField';
import { evaluateHand } from '../shared/engine/pokerEngine';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** Midnight in Berlin, a Thursday. */
const DAWN = Date.parse('2026-12-23T23:00:00Z');
const GENERATED = ['mondfuchs_12', 'Kaito.r', 'riverhai83'];
const count = (at: number, ...where: string[]) => ROSTER.filter((n) => where.includes(presenceOf(n, at))).length;

describe('when simulated players are around', () => {
  it('follows the evening: most of them at nine, nearly nobody at five', () => {
    expect(count(DAWN + 21 * HOUR, 'online', 'table') / ROSTER.length).toBeGreaterThan(0.45);
    expect(count(DAWN + 21 * HOUR, 'online') / ROSTER.length).toBeGreaterThan(0.18);
    expect(count(DAWN + 14 * HOUR, 'online', 'table') / ROSTER.length).toBeLessThan(0.25);
    expect(count(DAWN + 5 * HOUR, 'online', 'table')).toBeLessThan(5);
  });

  it('lets nobody be there all the time and everybody be there regularly', () => {
    for (const name of [...ROSTER.slice(0, 60), ...GENERATED]) {
      const seen = Array.from({ length: 14 * 24 }, (_, h) => presenceOf(name, DAWN + h * HOUR) !== 'offline');
      const share = seen.filter(Boolean).length / seen.length;
      const days = Array.from({ length: 14 }, (_, d) => seen.slice(d * 24, d * 24 + 24).some(Boolean)).filter(Boolean).length;
      expect(share, name).toBeGreaterThan(0.03);
      expect(share, name).toBeLessThan(0.35);
      expect(days, name).toBeGreaterThanOrEqual(6);
      expect(days, name).toBeLessThanOrEqual(14);
    }
  });

  it('knows when somebody comes back', () => {
    for (const name of [...ROSTER.slice(0, 40), ...GENERATED]) {
      const at = DAWN + 5 * HOUR;
      const next = nextAround(name, at);
      if (next === at) continue;
      expect(presenceOf(name, next), name).not.toBe('offline');
      expect(presenceOf(name, next - MINUTE), name).toBe('offline');
      expect(next - at).toBeLessThan(6 * 24 * HOUR);
    }
  });

  it('answers a request soon when around, otherwise after coming back', () => {
    const at = DAWN + 5 * HOUR;
    const away = ROSTER.find((n) => presenceOf(n, at) === 'offline')!;
    expect(answersRequestAt(away, at, false, () => 0.5)).toBeGreaterThan(nextAround(away, at));
    const here = ROSTER.find((n) => presenceOf(n, DAWN + 21 * HOUR) === 'online')!;
    expect(answersRequestAt(here, DAWN + 21 * HOUR, false, () => 0.99) - (DAWN + 21 * HOUR)).toBeLessThan(4 * MINUTE);
    expect(answersRequestAt(away, at, true, () => 0.99) - at).toBeLessThan(MINUTE);
  });
});

describe('what simulated players have played', () => {
  const NOW = DAWN + 21 * HOUR;

  it('is the same whoever asks, however the name is written', () => {
    for (const name of [...ROSTER.slice(0, 20), ...GENERATED]) expect(careerOf(name.toUpperCase(), NOW)).toEqual(careerOf(name, NOW));
  });

  it('only grows, also into the next season', () => {
    const moments = [NOW, NOW + 20 * MINUTE, NOW + 3 * HOUR, NOW + 30 * 24 * HOUR, NOW + 120 * 24 * HOUR];
    for (const name of [...ROSTER.slice(0, 12), ...GENERATED]) {
      const careers = moments.map((t) => careerOf(name, t));
      for (let i = 1; i < careers.length; i++) {
        const [a, b] = [careers[i - 1]!, careers[i]!];
        for (const key of ['hands', 'won', 'played', 'showdowns', 'showdownsWon', 'folds', 'goodFolds', 'potBb'] as const) expect(b[key], `${name} ${key}`).toBeGreaterThanOrEqual(a[key]);
        if (a.best) expect(b.best!.score).toBeGreaterThanOrEqual(a.best.score);
      }
      expect(careers.at(-1)!.hands).toBeGreaterThan(careers[0]!.hands);
    }
  });

  it('fits together and looks like people: nobody wins every second hand, no two are alike', () => {
    const all = ROSTER.map((n) => careerOf(n, NOW));
    for (const [i, c] of all.entries()) {
      const name = ROSTER[i]!;
      expect(c.hands, name).toBeGreaterThan(50);
      expect(c.won / c.hands, name).toBeLessThan(0.35);
      expect(c.showdownsWon, name).toBeLessThanOrEqual(c.won);
      expect(c.showdowns, name).toBeLessThanOrEqual(c.played);
      expect(c.goodFolds, name).toBeLessThanOrEqual(c.folds);
      expect(c.best!.cards, name).toHaveLength(5);
      expect(new Set(c.best!.cards).size, name).toBe(5);
      expect(evaluateHand(c.best!.cards).score, name).toBe(c.best!.score);
    }
    expect(new Set(all.map((c) => c.hands)).size).toBeGreaterThan(ROSTER.length * 0.95);
    expect(new Set(all.map((c) => c.best!.cards.join())).size).toBeGreaterThan(ROSTER.length / 2);
    const royal = all.filter((c) => evaluateHand(c.best!.cards).name === 'Royal Flush').length;
    expect(royal / all.length).toBeLessThan(0.2);
    expect(new Set(ROSTER.map(styleOf)).size).toBe(4);
  });

  it('has the RP of the Rangliste, and none for names that are not on it', () => {
    const field = seasonFieldAt(NOW);
    for (const p of field) expect(rankPointsOf(p.name, NOW)).toBe(p.rp);
    const unlisted = REGULARS.find((n) => !SEASON_CAST.includes(n))!;
    for (const name of [unlisted, ...GENERATED]) expect(rankPointsOf(name, NOW)).toBeNull();
  });
});

describe('the opponents at a Competitive table', () => {
  const EVENING = Date.parse('2027-02-25T20:00:00Z'); // every league has players by then
  const leagueOf = (rp: number) => getRankForRp(rp).id;

  it.each([
    ['basalt', ['bronze']],
    ['aizome', ['silber']],
    ['hinoki', ['gold']],
    ['shogun', ['platin', 'diamant']],
  ] as const)('at %s come from the league that plays there', (tier, leagues) => {
    const leases = new RegularLeases(ROSTER);
    const names: string[] = [];
    for (let more = ['']; more.length; names.push(...more)) more = leases.lease('T', 6, names, EVENING, Math.random, (n) => turnFor(n, tier, EVENING));
    expect(names.length).toBeGreaterThan(10);
    expect(new Set(names.map((n) => leagueOf(rankPointsOf(n, EVENING)!)))).toEqual(new Set(leagues));
    // Whoever fills the other chairs is on no list and still belongs there.
    const { unlockRp } = getTier(tier);
    for (const n of GENERATED) expect(leagueOf(rankPointsAbove(n, unlockRp)!)).toBe(leagues[0]);
  });

  it('are not sorted by league in Casual, and whoever is on no list has no RP there', () => {
    for (const n of ROSTER) expect(turnFor(n, null, EVENING) === null).toBe(presenceOf(n, EVENING) === 'offline');
    for (const n of GENERATED) expect(rankPointsAbove(n, null)).toBeNull();
  });
});
