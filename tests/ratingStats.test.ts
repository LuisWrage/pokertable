import { describe, expect, it } from 'vitest';
import {
  aggregate, formatStat, handStats, netMicroBB, splitSessionBySeason, summarizeSession, validateHand,
  type HandStatsInput,
} from '../party/rating/stats';
import { SEASON_ANCHOR_MS, SEASON_MS, seasonAt } from '../party/rating/rating';

const deepVsShort: HandStatsInput = {
  eventId: 'h1', startedMs: 0, bigBlind: 10,
  players: [
    { playerId: 'deep', startChips: 4000, committed: 4000, returned: 3000, showdown: true },
    { playerId: 'short', startChips: 1000, committed: 1000, returned: 0, showdown: true },
  ],
  awards: [{ potNo: 0, playerId: 'short', chips: 2000 }],
};

describe('per-hand stats', () => {
  it('treats the uncalled return as the own stack, never as a win (4.000 vs 1.000)', () => {
    const [deep, short] = handStats(deepVsShort);
    expect(deep).toMatchObject({ endChips: 3000, netChips: -1000, netMicroBB: -100_000_000, wonPot: false, wonAtShowdown: false });
    expect(short).toMatchObject({ endChips: 2000, netChips: 1000, netMicroBB: 100_000_000, wonAtShowdown: true });
  });

  it('rejects broken conservation, foreign awards and over-returns', () => {
    expect(validateHand({ ...deepVsShort, awards: [{ potNo: 0, playerId: 'short', chips: 1999 }] }).join())
      .toMatch(/conservation/);
    expect(validateHand({ ...deepVsShort, awards: [{ potNo: 0, playerId: 'ghost', chips: 2000 }] }).join())
      .toMatch(/non-participant/);
    const bad = structuredClone(deepVsShort);
    bad.players[0]!.returned = 4001;
    expect(validateHand(bad).join()).toMatch(/returned>committed/);
    const end = structuredClone(deepVsShort);
    end.players[1]!.endChips = 2001;
    expect(() => handStats(end)).toThrow(/endChips short/);
  });

  it('counts a split and a side pot share as a showdown win, once', () => {
    const hand: HandStatsInput = {
      eventId: 'h2', startedMs: 0, bigBlind: 20,
      players: [
        { playerId: 'a', startChips: 500, committed: 500, returned: 0, showdown: true },
        { playerId: 'b', startChips: 2000, committed: 1500, returned: 0, showdown: true },
        { playerId: 'c', startChips: 3000, committed: 1500, returned: 0, showdown: true },
        { playerId: 'd', startChips: 800, committed: 100, returned: 0, showdown: false }, // folded contribution
      ],
      // main pot 500*3 + 100 = 1600 won by a; side pot 1000*2 split between b and c
      awards: [{ potNo: 0, playerId: 'a', chips: 1600 }, { potNo: 1, playerId: 'b', chips: 1000 },
        { potNo: 1, playerId: 'c', chips: 1000 }],
    };
    const s = handStats(hand);
    expect(s.map(x => [x.playerId, x.netChips, x.wonAtShowdown])).toEqual([
      ['a', 1100, true], ['b', -500, true], ['c', -500, true], ['d', -100, false]]);
    expect(s.reduce((t, x) => t + x.netChips, 0)).toBe(0);
    expect(aggregate(s.filter(x => x.playerId === 'b'))).toMatchObject({ showdowns: 1, showdownWins: 1, wsd: 1 });
  });

  it('rounds net BB to micro-BB half away from zero', () => {
    expect(netMicroBB(1, 3)).toBe(333_333);
    expect(netMicroBB(-1, 3)).toBe(-333_333);
    expect(netMicroBB(1, 2_000_000)).toBe(1); // 0.5 -> 1
    expect(netMicroBB(-1, 2_000_000)).toBe(-1);
  });
});

describe('aggregates', () => {
  it('keeps refills between hands out of the result and computes BB/100', () => {
    // Bust 1000 at bb 10, refill to 1000, then win 300 at bb 20 (blinds changed between hands).
    const h1 = handStats({ eventId: 'r1', startedMs: 0, bigBlind: 10, awards: [{ potNo: 0, playerId: 'o', chips: 2000 }],
      players: [{ playerId: 'p', startChips: 1000, committed: 1000, returned: 0, showdown: true },
        { playerId: 'o', startChips: 5000, committed: 1000, returned: 0, showdown: true }] });
    const h2 = handStats({ eventId: 'r2', startedMs: 1, bigBlind: 20, awards: [{ potNo: 0, playerId: 'p', chips: 600 }],
      players: [{ playerId: 'p', startChips: 1000, committed: 300, returned: 0, showdown: false },
        { playerId: 'o', startChips: 6000, committed: 300, returned: 0, showdown: false }] });
    const mine = [h1[0]!, h2[0]!];
    const session = summarizeSession('v1', mine, true);
    expect(session).toMatchObject({ hands: 2, netChips: -700, profitable: false });
    const agg = aggregate(mine, [session]);
    // -100 BB + 15 BB over two hands -> BB/100 = 100 * -85 / 2
    expect(agg.netMicroBB).toBe(-85_000_000);
    expect(agg.bbPer100).toBe(-4250);
    expect(agg).toMatchObject({ showdowns: 1, showdownWins: 0, wsd: 0, sessions: 1, profitableSessions: 0, profitableShare: 0 });
  });

  it('returns null for missing denominators and renders them as a dash', () => {
    const empty = aggregate([], [summarizeSession('v0', [], true), summarizeSession('open', [], false)]);
    expect(empty).toMatchObject({ hands: 0, bbPer100: null, wsd: null, sessions: 1, profitableSessions: 0 });
    expect(summarizeSession('v0', [], true).profitable).toBe(false); // net > 0 needs at least one hand
    expect(aggregate([]).profitableShare).toBeNull();
    expect(formatStat(null)).toBe('–');
    expect(formatStat(12.345, 1, ' BB/100')).toBe('12.3 BB/100');
  });

  it('splits a visit across a season boundary for the season quota only', () => {
    const boundary = SEASON_ANCHOR_MS + SEASON_MS;
    const mk = (id: string, at: number, net: number) => ({ eventId: id, playerId: 'p', startedMs: at, startChips: 1000,
      endChips: 1000 + net, netChips: net, netMicroBB: net * 100_000, showdown: false, wonPot: net > 0, wonAtShowdown: false });
    const hands = [mk('a', boundary - 60_000, 200), mk('b', boundary - 1, -50), mk('c', boundary, -300)];
    const parts = splitSessionBySeason('v', hands, ms => seasonAt(ms)?.id ?? null);
    expect([...parts.keys()]).toEqual(['S001', 'S002']);
    expect(parts.get('S001')).toMatchObject({ hands: 2, netChips: 150, profitable: true });
    expect(parts.get('S002')).toMatchObject({ hands: 1, netChips: -150 * 2, profitable: false });
    expect(summarizeSession('v', hands, true)).toMatchObject({ hands: 3, netChips: -150, profitable: false });
  });
});
