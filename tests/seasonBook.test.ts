import { describe, expect, it } from 'vitest';
import type { Tally } from '../src/challenges/progress';
import { EMPTY_CAREER } from '../src/social/career';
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
    expect(await book.career('acc_a', NOW)).toEqual({ rp: 18, career: EMPTY_CAREER });
    const hands = (n: number): Tally => ({ hands: n, lines: [], tasks: [], career: { ...EMPTY_CAREER, hands: n, won: 2, potBb: n } });
    await book.count('acc_a', 'h1', hands(10), NOW);
    await book.count('acc_a', 'h2', hands(12), Date.parse('2027-05-01T18:00:00Z'));
    expect(await book.career('acc_a', NOW)).toEqual({ rp: 18, career: { ...EMPTY_CAREER, hands: 22, won: 4, potBb: 12 } });
  });

  it('counts a booking once, however often it is sent', async () => {
    const { book } = withAccount('acc_a');
    for (let i = 0; i < 3; i++) await book.count('acc_a', 'h1', win('flush'), NOW);
    expect(await book.view('acc_a', NOW)).toMatchObject({ rp: 3, season: { flush: 1 } });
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
    expect((await book.standing('acc_a', NOW)).keepsakes).toEqual([]);
    await book.count('acc_a', 'h2', win('quads'), next);
    expect(await book.view('acc_a', next)).toMatchObject({ seasonId: 'S2', rp: 11, season: { quads: 1 }, keepsakes: ['win_gold_seam'] });
  });

  it('gives the badge of a straight flush and of a royal flush with the first win', async () => {
    const { book } = withAccount('acc_a');
    await book.count('acc_a', 'h1', win('straightFlush'), NOW);
    expect((await book.standing('acc_a', NOW)).keepsakes).toEqual(['badge_straight_flush']);
    await book.count('acc_a', 'h2', win('royalFlush'), NOW);
    expect((await book.standing('acc_a', NOW)).keepsakes).toEqual(['badge_straight_flush', 'badge_royal_flush']);
  });
});
