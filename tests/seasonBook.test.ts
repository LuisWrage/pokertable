import { describe, expect, it } from 'vitest';
import type { Tally } from '../shared/challenges/seasonProgress';
import { seasonFieldAt } from '../shared/competitive/seasonField';
import { MEISTER_TOP_N } from '../shared/competitive/tiers';
import { EMPTY_CAREER } from '../shared/social/career';
import { D1SeasonBook } from '../worker/seasonBook';
import { addAccount } from './support/account';
import { rows, sqliteD1, type FakeD1 } from './support/sqlite';

const NOW = Date.parse('2026-12-23T18:00:00Z');
const win = (...lines: Tally['lines']): Tally => ({ hands: 1, lines, tasks: [] });

function withAccount(...ids: string[]): { db: FakeD1; book: D1SeasonBook } {
  const db = sqliteD1();
  for (const id of ids) addAccount(db, id);
  return { db, book: new D1SeasonBook(db, [0, 0]) };
}

describe('season book', () => {
  it('starts everybody at 0 and adds hands and sessions to one row', async () => {
    const { db, book } = withAccount('acc_a');
    expect(await book.standing('acc_a', NOW)).toEqual({ rp: 0, leaves: [], keepsakes: [] });
    expect(await book.count('acc_a', 'h1', win('pair'), NOW)).toEqual({ rp: 1, steps: [{ name: 'Paar', count: 1, goal: 1, rp: 1 }] });
    await book.settle('acc_a', 's1', { rpDelta: 18, hands: 20, netBb: 36, early: false }, NOW);
    expect(await book.view('acc_a', NOW)).toMatchObject({ seasonId: 'S1', rp: 19, season: { pair: 1 }, competitive: { sessions: 1, hands: 20, netBb: 36 }, booked: ['h1', 's1'] });
    expect(rows(db.db, 'SELECT season, rp, version FROM account_seasons')).toEqual([{ season: 'S1', rp: 19, version: 2 }]);
  });

  it('adds up the careers of all seasons, also of rows from before there were any', async () => {
    const { db, book } = withAccount('acc_a');
    await book.settle('acc_a', 's1', { rpDelta: 18, hands: 20, netBb: 36, early: false }, NOW);
    db.db.exec(`UPDATE account_seasons SET progress = json_remove(progress, '$.career')`);
    expect(await book.career('acc_a', NOW)).toEqual({ rp: 18, career: EMPTY_CAREER, weeks: null });
    const hands = (n: number): Tally => ({ hands: n, lines: [], tasks: [], career: { ...EMPTY_CAREER, hands: n, won: 2, potBb: n } });
    await book.count('acc_a', 'h1', hands(10), NOW);
    await book.count('acc_a', 'h2', hands(12), Date.parse('2027-05-01T18:00:00Z'));
    expect(await book.career('acc_a', NOW)).toEqual({ rp: 18, career: { ...EMPTY_CAREER, hands: 22, won: 4, potBb: 12 }, weeks: null });
  });

  it('keeps the last weeks for the comparison, over the end of a season and with a week left out', async () => {
    const { book } = withAccount('acc_a');
    const day = (iso: string) => Date.parse(`${iso}T18:00:00Z`);
    const played = (id: string, hands: number, iso: string) => book.count('acc_a', id, { hands, lines: [], tasks: [], career: { ...EMPTY_CAREER, hands, won: 1 } }, day(iso));
    await played('h1', 10, '2027-03-16');
    // Season 1 ends on Wednesday, March 31: both halves are one week.
    await played('h2', 12, '2027-03-30');
    await played('h3', 13, '2027-04-02');
    await played('h4', 14, '2027-04-06');
    expect((await book.career('acc_a', day('2027-04-06'))).weeks).toEqual({ last: expect.objectContaining({ hands: 25, won: 2 }), before: expect.objectContaining({ hands: 10 }) });
    expect((await book.view('acc_a', day('2027-04-02'))).weeks).toBeNull();
    // Nothing played last week: nothing to say.
    expect((await book.career('acc_a', day('2027-04-20'))).weeks).toBeNull();
  });

  it('counts a booking once, however often it is sent', async () => {
    const { book } = withAccount('acc_a');
    for (let i = 0; i < 3; i++) await book.count('acc_a', 'h1', win('flush'), NOW);
    expect(await book.view('acc_a', NOW)).toMatchObject({ rp: 3, season: { flush: 1 } });
  });

  it('takes the RP for new chips once per id, and more for every further refill of the day', async () => {
    const { book } = withAccount('acc_a');
    await book.settle('acc_a', 's1', { rpDelta: 100, hands: 20, netBb: 200, early: false }, NOW);
    expect(await book.refill('acc_a', 'refill:1', 'basalt', 10, NOW)).toBe(true);
    expect(await book.refill('acc_a', 'refill:1', 'basalt', 10, NOW)).toBe(true);
    expect(await book.view('acc_a', NOW)).toMatchObject({ rp: 90, refillsToday: 1, competitive: { sessions: 1 } });
    // Dearer than the player saw: nothing happens.
    expect(await book.refill('acc_a', 'refill:2', 'basalt', 10, NOW)).toBe(false);
    expect(await book.refill('acc_a', 'refill:2', 'basalt', 20, NOW)).toBe(true);
    expect(await book.view('acc_a', NOW)).toMatchObject({ rp: 70, refillsToday: 2 });
    const tomorrow = NOW + 86_400_000;
    expect((await book.view('acc_a', tomorrow)).refillsToday).toBe(0);
    expect(await book.refill('acc_a', 'refill:3', 'basalt', 20, tomorrow)).toBe(true);
    expect((await book.view('acc_a', tomorrow)).rp).toBe(60);
  });

  it('never sells chips for a table the payment would close, or without enough RP', async () => {
    const { db, book } = withAccount('acc_a');
    expect(await book.refill('acc_a', 'refill:1', 'basalt', 10, NOW)).toBe(false);
    expect(rows(db.db, 'SELECT * FROM account_seasons')).toEqual([]);
    await book.settle('acc_a', 's1', { rpDelta: 319, hands: 20, netBb: 200, early: false }, NOW);
    expect(await book.refill('acc_a', 'refill:2', 'aizome', 20, NOW)).toBe(false);
    await book.settle('acc_a', 's2', { rpDelta: 1, hands: 20, netBb: 2, early: false }, NOW);
    expect(await book.refill('acc_a', 'refill:2', 'aizome', 20, NOW)).toBe(true);
    expect((await book.view('acc_a', NOW)).rp).toBe(300);
    expect(await book.refill('acc_gone', 'refill:4', 'basalt', 10, NOW)).toBe(false);
  });

  it('two devices that pay at the same moment pay one after the other', async () => {
    const { book } = withAccount('acc_a');
    await book.settle('acc_a', 's1', { rpDelta: 15, hands: 20, netBb: 30, early: false }, NOW);
    const paid = await Promise.all([1, 2].map((n) => book.refill('acc_a', `refill:${n}`, 'basalt', 10, NOW)));
    expect(paid.sort()).toEqual([false, true]);
    expect((await book.view('acc_a', NOW)).rp).toBe(5);
  });

  it('tries again after an outage and still names what was counted when only the answer got lost', async () => {
    const { db, book } = withAccount('acc_a');
    const prepare = db.prepare.bind(db);
    let lost = 1;
    db.prepare = (sql) => {
      const s = prepare(sql);
      return !sql.startsWith('INSERT') ? s : { ...s, bind: (...v) => {
        const bound = s.bind(...v);
        return { ...bound, run: async () => {
          const done = await bound.run();
          if (lost-- > 0) throw new Error('D1_ERROR: Network connection lost.');
          return done;
        } };
      } };
    };
    expect(await book.count('acc_a', 'h1', win('pair'), NOW)).toEqual({ rp: 1, steps: [{ name: 'Paar', count: 1, goal: 1, rp: 1 }] });
    expect((await book.view('acc_a', NOW)).rp).toBe(1);
    db.down = true;
    await expect(book.count('acc_a', 'h2', win('pair'), NOW)).rejects.toThrow('Network');
  });

  it('loses nothing when two tables of one account write at the same time', async () => {
    const { book } = withAccount('acc_a');
    await Promise.all(Array.from({ length: 5 }, (_, i) => book.count('acc_a', `h${i}`, win('pair'), NOW)));
    expect((await book.view('acc_a', NOW)).season.pair).toBe(5);
  });

  it('writes nothing for an account that was deleted', async () => {
    const { db, book } = withAccount('acc_a');
    expect(await book.count('acc_gone', 'h1', win('pair'), NOW)).toBeNull();
    expect(rows(db.db, 'SELECT * FROM account_seasons')).toEqual([]);
  });

  it('starts RP and stages again with the next season; what was earned for ever stays', async () => {
    const { book } = withAccount('acc_a');
    const next = Date.parse('2027-04-02T18:00:00Z');
    await book.count('acc_a', 'h1', win('pair', 'twoPair', 'trips', 'straight', 'flush', 'fullHouse'), NOW);
    expect((await book.standing('acc_a', NOW)).keepsakes).toEqual(['rim_bronze']);
    await book.count('acc_a', 'h2', win('quads'), next);
    expect(await book.view('acc_a', next)).toMatchObject({ seasonId: 'S2', rp: 11, season: { quads: 1 }, keepsakes: ['win_gold_seam', 'rim_bronze'] });
  });

  it('gives the badge of a straight flush and of a royal flush with the first win', async () => {
    const { book } = withAccount('acc_a');
    await book.count('acc_a', 'h1', win('straightFlush'), NOW);
    expect((await book.standing('acc_a', NOW)).keepsakes).toEqual(['badge_straight_flush', 'rim_bronze']);
    await book.count('acc_a', 'h2', win('royalFlush'), NOW);
    expect((await book.standing('acc_a', NOW)).keepsakes).toEqual(['badge_straight_flush', 'badge_royal_flush', 'rim_bronze']);
  });

  it('brings the rim of every league that was reached, and keeps it when RP or the season are gone', async () => {
    const { book } = withAccount('acc_a');
    const rims = async (at = NOW) => (await book.standing('acc_a', at)).keepsakes;
    const session = (id: string, rpDelta: number, at = NOW) => book.settle('acc_a', id, { rpDelta, hands: 20, netBb: 0, early: false }, at);
    await session('s0', -10);
    expect(await rims()).toEqual([]);
    await session('s1', 299);
    expect(await rims()).toEqual(['rim_bronze']);
    await session('s2', 501);
    expect(await rims()).toEqual(['rim_bronze', 'rim_silber', 'rim_gold']);
    await session('s3', -700);
    expect(await rims()).toEqual(['rim_bronze', 'rim_silber', 'rim_gold']);
    const next = Date.parse('2027-04-02T18:00:00Z');
    await session('s4', 5, next);
    expect(await rims(next)).toEqual(['rim_bronze', 'rim_silber', 'rim_gold']);
  });

  it('gives the rim of the Meister only to the best places of the season', async () => {
    const { book } = withAccount('acc_a', 'acc_b');
    const at25 = seasonFieldAt(NOW).map((p) => p.rp).sort((a, b) => b - a)[MEISTER_TOP_N - 1];
    const diamond = 2600;
    const session = (id: string, rpDelta: number) => book.settle(id, `s-${id}`, { rpDelta, hands: 20, netBb: 0, early: false }, NOW);
    await session('acc_a', Math.max(diamond, at25 + 1));
    expect((await book.standing('acc_a', NOW)).keepsakes).toContain('rim_meister');
    // Diamant RP behind 25 better players: only where the field is that strong.
    await session('acc_b', at25 > diamond ? diamond : diamond - 1);
    const rims = (await book.standing('acc_b', NOW)).keepsakes;
    expect(rims).toContain(at25 > diamond ? 'rim_diamant' : 'rim_platin');
    expect(rims).not.toContain('rim_meister');
  });

  it('counts the league of RP that were won before leagues were remembered', async () => {
    const { db, book } = withAccount('acc_a');
    await book.settle('acc_a', 's1', { rpDelta: 340, hands: 20, netBb: 0, early: false }, NOW);
    db.db.exec(`UPDATE account_seasons SET progress = json_remove(progress, '$.league')`);
    expect((await book.standing('acc_a', NOW)).keepsakes).toEqual(['rim_bronze', 'rim_silber']);
    await book.settle('acc_a', 's2', { rpDelta: -200, hands: 20, netBb: 0, early: false }, NOW);
    expect((await book.standing('acc_a', NOW)).keepsakes).toEqual(['rim_bronze', 'rim_silber']);
  });
});
