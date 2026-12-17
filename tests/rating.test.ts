import { describe, expect, it } from 'vitest';
import {
  DAY_MS, RatingEngine, SEASON_ANCHOR_MS, SEASON_MS, START_MILLI, badgeCutoff, blockChange, blockChangeMilli,
  decayStep, expectation, kFactor, rankSeason, seasonAt, seasonByIndex, softReset, utcDay,
  type RatingEffect, type RatingHandInput,
} from '../party/rating/rating';

const T0 = SEASON_ANCHOR_MS + 3600_000; // 01:00 UTC on the first season day
const equal = (n: number, netBBTotal = 0, self = START_MILLI, opp = START_MILLI) =>
  Array.from({ length: n }, (_, i) => ({
    selfMilli: self, opponentsMilli: opp, netMicroBB: i === 0 ? netBBTotal * 1_000_000 : 0,
  }));

let seq = 0;
function hand(players: Array<[string, number]>, at: number, over: Partial<RatingHandInput> = {}): RatingHandInput {
  seq += 1;
  return {
    eventId: `e${seq}`, pool: 'ranked', startedMs: at, settledMs: at + 60_000, bigBlind: 10, serverConfirmed: true,
    players: players.map(([playerId, net]) => ({ playerId, kind: 'human', startChips: 1000, endChips: 1000 + net })),
    ...over,
  };
}
const posted = (fx: RatingEffect[]) => fx.filter(e => e.type === 'blockPosted') as Extract<RatingEffect, { type: 'blockPosted' }>[];

describe('draft-tanh-v1 math (examples from the V3 handover)', () => {
  it('K=16, ten hands, equal strength and 0 BB gives exactly 0', () => {
    expect(blockChange(16, equal(10))).toBe(0);
    expect(blockChangeMilli(16, equal(10))).toBe(0);
  });
  it('200 points ahead and 0 BB gives about -4.156, 200 behind +4.156', () => {
    expect(blockChangeMilli(16, equal(10, 0, 1_400_000, 1_200_000))).toBe(-4156);
    expect(blockChangeMilli(16, equal(10, 0, 1_200_000, 1_400_000))).toBe(4156);
    expect(blockChange(16, equal(10, 0, 1_400_000, 1_200_000))).toBeCloseTo(-4.15595, 5);
  });
  it('+500 BB at equal strength approaches +8', () => {
    const c = blockChange(16, equal(10, 500));
    expect(c).toBeLessThan(8);
    expect(c).toBeGreaterThan(7.9999);
    expect(blockChangeMilli(16, equal(10, 500))).toBe(8000);
  });
  it('two remainder hands with +10 BB together give about +1.219', () => {
    expect(blockChange(16, equal(2, 10))).toBeCloseTo(1.2186, 4);
    expect(blockChangeMilli(16, equal(2, 10))).toBe(1219);
  });
  it('expectation is symmetric and K follows the schedule', () => {
    expect(expectation(1_200_000, 1_200_000)).toBe(0.5);
    expect(expectation(1_300_000, 1_100_000) + expectation(1_100_000, 1_300_000)).toBeCloseTo(1, 12);
    expect([kFactor(0, 2_000_000), kFactor(29, 1_000_000), kFactor(30, 1_799_999), kFactor(30, 1_800_000)])
      .toEqual([32, 32, 16, 12]);
  });
  it('decay and soft reset respect floor and rounding', () => {
    expect(decayStep(1_500_000)).toBe(1_485_000);
    expect(decayStep(1_408_000)).toBe(1_400_000);
    expect(decayStep(1_400_000)).toBe(1_400_000);
    expect(decayStep(1_300_000)).toBe(1_300_000);
    expect(softReset(1_600_000)).toBe(1_400_000);
    expect(softReset(1_000_001)).toBe(1_100_000); // -199.999 / 2 = -99.9995 -> half away from zero
    expect(softReset(1_200_000)).toBe(1_200_000);
  });
});

describe('seasons and ranking', () => {
  it('uses 30-day windows from the 2027-01-01 UTC anchor, start inclusive', () => {
    expect(new Date(SEASON_ANCHOR_MS).toISOString()).toBe('2027-01-01T00:00:00.000Z');
    expect(seasonAt(SEASON_ANCHOR_MS - 1)).toBeNull();
    expect(seasonAt(SEASON_ANCHOR_MS)!.id).toBe('S001');
    expect(seasonAt(SEASON_ANCHOR_MS + SEASON_MS - 1)!.index).toBe(0);
    expect(seasonAt(SEASON_ANCHOR_MS + SEASON_MS)!.id).toBe('S002');
    expect(seasonByIndex(1).endMs - seasonByIndex(1).startMs).toBe(2_592_000_000);
  });
  it('shares ranks on ties and cuts percentiles to whole places', () => {
    const field = Array.from({ length: 20 }, (_, i) => ({ playerId: `p${String(i).padStart(2, '0')}`,
      ratingMilli: 1_500_000 - i * 1000, hands: 100 }));
    field[1]!.ratingMilli = field[0]!.ratingMilli; // tie for first place
    field.push({ playerId: 'few', ratingMilli: 9_999_000, hands: 99 }); // below minimum hands
    const ranked = rankSeason(field);
    expect(ranked).toHaveLength(20);
    expect(ranked.map(r => r.rank).slice(0, 4)).toEqual([1, 1, 3, 4]);
    // 20 players: top 1 % -> floor(0.2) = 0 places, top 10 % -> 2 places, top 25 % -> 5 places.
    expect([badgeCutoff(1, 20), badgeCutoff(10, 20), badgeCutoff(25, 20)]).toEqual([0, 2, 5]);
    expect(ranked.map(r => r.badge).slice(0, 6)).toEqual([
      'badge_season_10', 'badge_season_10', 'badge_season_25', 'badge_season_25', 'badge_season_25', null]);
    expect(rankSeason(field.slice(0, 3)).every(r => r.badge === null)).toBe(true); // small field: nobody
    const hundred = Array.from({ length: 100 }, (_, i) => ({ playerId: `q${i}`, ratingMilli: 2_000_000 - i, hands: 150 }));
    expect(rankSeason(hundred)[0]!.badge).toBe('badge_season_01');
    expect(rankSeason(hundred)[1]!.badge).toBe('badge_season_10');
  });
});

describe('RatingEngine blocks', () => {
  it('rates only confirmed human-only ranked hands, once per event', () => {
    const e = new RatingEngine();
    expect(e.applyHand(hand([['a', 0], ['b', 0]], T0, { pool: 'practice' }))).toMatchObject({ reason: 'pool' });
    expect(e.applyHand(hand([['a', 0], ['b', 0]], T0, { pool: 'simulation' }))).toMatchObject({ reason: 'pool' });
    expect(e.applyHand(hand([['a', 0], ['b', 0]], T0, { serverConfirmed: false }))).toMatchObject({ reason: 'unconfirmed' });
    const mixed = hand([['a', 0], ['b', 0]], T0);
    mixed.players[1]!.kind = 'ai';
    expect(e.applyHand(mixed)).toMatchObject({ status: 'ignored', reason: 'non-human' });
    expect(e.applyHand(hand([['a', 0]], T0))).toMatchObject({ reason: 'too-few' });
    expect(e.applyHand(hand([['a', 0], ['b', 0]], SEASON_ANCHOR_MS - 1))).toMatchObject({ reason: 'no-season' });
    expect(e.allPlayers()).toHaveLength(0);
    const h = hand([['a', 50], ['b', -50]], T0);
    expect(e.applyHand(h).status).toBe('rated');
    expect(e.applyHand({ ...h })).toEqual({ status: 'duplicate', effects: [] }); // reconnect redelivery
    expect(e.get('a')!.ratedHands).toBe(1);
  });

  it('closes 10-hand blocks, ends the provisional phase at hand 30 and switches K', () => {
    const e = new RatingEngine();
    const reasons: string[] = [];
    const ks: number[] = [];
    for (let i = 0; i < 4; i++) {
      for (const fx of e.applyHand(hand([['a', 0], ['b', 0]], T0 + i * 60_000)).effects) {
        if (fx.type === 'blockOpened' && fx.row.player_id === 'a') ks.push(fx.row.k);
      }
    }
    // exit after 4 hands -> partial block
    reasons.push(...posted(e.exit('a', T0 + 10 * 60_000)).map(p => p.reason));
    expect(e.exit('a', T0 + 11 * 60_000)).toEqual([]); // idempotent
    for (let i = 4; i < 45; i++) {
      for (const fx of e.applyHand(hand([['a', 0], ['c', 0]], T0 + i * 60_000)).effects) {
        if (fx.type === 'blockOpened' && fx.row.player_id === 'a') ks.push(fx.row.k);
        if (fx.type === 'blockPosted' && fx.playerId === 'a') reasons.push(fx.reason);
      }
    }
    // hands 1-4 exit, 5-14 full, 15-24 full, 25-30 provisional, 31-40 full, 41-45 open
    expect(reasons).toEqual(['exit', 'full', 'full', 'provisional', 'full']);
    expect(ks).toEqual([32, 32, 32, 32, 16, 16]);
    expect(e.get('a')!.open!.members).toHaveLength(5);
    expect(e.get('a')!.ratedHands).toBe(45);
  });

  it('uses the rating at hand time for opponents and is independent of player order', () => {
    const run = (order: 'ab' | 'ba') => {
      const e = new RatingEngine();
      for (let i = 0; i < 10; i++) {
        const players: Array<[string, number]> = [['a', 20], ['b', -20]];
        e.applyHand(hand(order === 'ab' ? players : [players[1]!, players[0]!], T0 + i * 1000, { eventId: `x${i}` }));
      }
      return [e.ratingOf('a'), e.ratingOf('b')];
    };
    expect(run('ab')).toEqual(run('ba'));
    const [a, b] = run('ab');
    expect(a).toBeGreaterThan(START_MILLI);
    expect(b).toBeLessThan(START_MILLI);
    // K=32, 10 hands, +2 BB each = +20 BB -> S = (1 + tanh(20 / 50)) / 2, E = 0.5
    expect(a! - START_MILLI).toBe(Math.round(32 * ((1 + Math.tanh(0.4)) / 2 - 0.5) * 1000));
    expect(b! - START_MILLI).toBe(-(a! - START_MILLI));
  });

  it('rounds only at block end', () => {
    const e = new RatingEngine();
    for (let i = 0; i < 9; i++) e.applyHand(hand([['a', 3], ['b', -3]], T0 + i));
    expect(e.ratingOf('a')).toBe(START_MILLI); // nothing posted within an open block
    e.applyHand(hand([['a', 3], ['b', -3]], T0 + 9));
    expect(e.ratingOf('a') - START_MILLI).toBe(blockChangeMilli(32, equal(10, 3)));
  });
});

describe('RatingEngine decay', () => {
  it('starts on the 8th full inactive UTC day, 15 per day, floor 1400, idempotent', () => {
    const e = new RatingEngine();
    // Push a to ~1450 via a restore, then let him be inactive.
    e.applyHand(hand([['a', 0], ['b', 0]], T0));
    const snap = e.snapshot();
    snap.players.find(p => p.playerId === 'a')!.ratingMilli = 1_450_000;
    const r = RatingEngine.restore(snap);
    r.exit('a', T0 + 1000);
    const day0 = utcDay(T0);
    expect(r.tick((day0 + 8) * DAY_MS)).toEqual([]); // day0+7 has elapsed, not yet the 8th
    expect(r.tick((day0 + 9) * DAY_MS - 1)).toEqual([]);
    const first = r.tick((day0 + 9) * DAY_MS).filter(f => f.type === 'decay' && f.history.player_id === 'a');
    expect(first.map(f => (f.type === 'decay' ? [f.history.day_utc, f.history.after_milli] : null)))
      .toEqual([[day0 + 8, 1_435_000]]);
    expect(r.tick((day0 + 9) * DAY_MS + 5000)).toEqual([]); // same day again: nothing
    const rest = r.tick((day0 + 20) * DAY_MS).filter(f => f.type === 'decay' && f.history.player_id === 'a');
    expect(rest.map(f => (f.type === 'decay' ? f.history.after_milli : 0))).toEqual([1_420_000, 1_405_000, 1_400_000]);
    expect(r.ratingOf('a')).toBe(1_400_000);
    expect(r.ratingOf('b')).toBe(START_MILLI); // <= 1400 never decays
  });

  it('gives the same result whether the job ran daily or once', () => {
    const build = () => {
      const e = new RatingEngine();
      e.applyHand(hand([['a', 0], ['b', 0]], T0, { eventId: 'only' }));
      const s = e.snapshot();
      s.players.find(p => p.playerId === 'a')!.ratingMilli = 1_700_000;
      return RatingEngine.restore(s);
    };
    const daily = build();
    const dailyFx: RatingEffect[] = [];
    for (let d = 1; d <= 45; d++) dailyFx.push(...daily.tick(T0 + d * DAY_MS));
    const once = build();
    const onceFx = once.tick(T0 + 45 * DAY_MS);
    const byPlayer = (fx: RatingEffect[], id: string) =>
      fx.filter(f => ('history' in f ? f.history.player_id : '') === id);
    for (const id of ['a', 'b']) expect(byPlayer(onceFx, id)).toEqual(byPlayer(dailyFx, id));
    expect(onceFx).toHaveLength(dailyFx.length);
    expect(once.snapshot()).toEqual(daily.snapshot());
    // includes a season rollover at day 30 with soft reset
    expect(onceFx.some(f => f.type === 'reset')).toBe(true);
  });
});

describe('RatingEngine season boundary', () => {
  it('assigns by hand start, closes the open block at the boundary and resets', () => {
    const e = new RatingEngine();
    const end = seasonByIndex(0).endMs;
    for (let i = 0; i < 5; i++) e.applyHand(hand([['a', 40], ['b', -40]], end - 10 * 60_000 + i));
    // started 1 ms before the boundary, settled after: still season 1
    const late = e.applyHand(hand([['a', 40], ['b', -40]], end - 1, { settledMs: end + 120_000 }));
    expect(late.effects.filter(f => f.type === 'blockOpened')).toHaveLength(0);
    expect(e.get('a')!.open!.members).toHaveLength(6);
    const next = e.applyHand(hand([['a', 0], ['b', 0]], end + 5_000));
    const types = next.effects.map(f => f.type);
    expect(types.slice(0, 2)).toEqual(['blockPosted', 'reset']);
    const p = posted(next.effects).find(x => x.playerId === 'a')!;
    expect(p).toMatchObject({ reason: 'season', postedMs: end });
    expect(p.history.season_id).toBe('S001');
    const opened = next.effects.find(f => f.type === 'blockOpened' && f.row.player_id === 'a');
    expect(opened && opened.type === 'blockOpened' && opened.row.season_id).toBe('S002');
    expect(e.get('a')!.finals[0]).toEqual({ ratingMilli: p.history.after_milli, hands: 6 });
    expect(e.ratingOf('a')).toBe(softReset(p.history.after_milli));
    // a late hand of season 1 is stale now for the rolled-over players
    expect(e.applyHand(hand([['a', 0], ['b', 0]], end - 2))).toMatchObject({ reason: 'stale-season' });
  });

  it('closes a season once, ranks with >= 100 hands and awards badges idempotently', () => {
    const e = new RatingEngine();
    const names = Array.from({ length: 12 }, (_, i) => `p${String(i).padStart(2, '0')}`);
    let t = T0;
    for (let round = 0; round < 110; round++) {
      for (let i = 0; i < names.length; i += 2) {
        e.applyHand(hand([[names[i]!, 12 - i], [names[i + 1]!, i - 12]], (t += 1000)));
      }
    }
    e.applyHand(hand([['casual1', 5], ['casual2', -5]], (t += 1000)));
    const end = seasonByIndex(0).endMs;
    expect(() => e.closeSeason(0, end - 1)).toThrow(/running/);
    const { result, effects } = e.closeSeason(0, end + DAY_MS);
    expect(result.standings).toHaveLength(12);
    expect(result.standings.map(s => s.playerId)).not.toContain('casual1');
    expect(result.standings[0]!.rank).toBe(1);
    // 12 players: top 10 % -> 1 place, top 25 % -> 3 places
    const badges = effects.filter(f => f.type === 'badge');
    expect(badges.map(b => (b.type === 'badge' ? b.row.item_id : ''))).toEqual(
      ['badge_season_10', 'badge_season_25', 'badge_season_25']);
    const again = e.closeSeason(0, end + 2 * DAY_MS);
    expect(again.effects).toEqual([]);
    expect(again.result).toEqual(result);
    expect(e.applyHand(hand([['p00', 0], ['p01', 0]], end - 5))).toMatchObject({ reason: 'season-closed' });
  });

  it('round-trips through a snapshot without changing behaviour', () => {
    const a = new RatingEngine();
    for (let i = 0; i < 17; i++) a.applyHand(hand([['x', i - 8], ['y', 8 - i], ['z', 0]], T0 + i * 1000, { eventId: `s${i}` }));
    const b = RatingEngine.restore(JSON.parse(JSON.stringify(a.snapshot())));
    const next = hand([['x', 5], ['y', -5], ['z', 0]], T0 + 99_000, { eventId: 'n' });
    expect(b.applyHand(next)).toEqual(a.applyHand(next));
    expect(b.snapshot()).toEqual(a.snapshot());
  });
});
