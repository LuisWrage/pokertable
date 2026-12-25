import { beforeEach, describe, expect, it } from 'vitest';
import { chanceAgainst, chancePreflop } from '../shared/daily/chance';
import { DAILY_SPOTS, priceOf, spotFrom, spotOfDay, type DailyStanding } from '../shared/daily/dailySpot';
import { replayFrames, watchesFromSeat } from '../shared/replay/handReplay';
import { dayNumber } from '../shared/utils/germanTime';
import { randomFrom } from '../shared/utils/seededRandom';
import { dailyWords } from '../src/daily/words';
import { DailyBook, forgetDaily, handleDaily, KEPT_DAYS } from '../worker/dailyHand';
import { addAccount } from './support/account';
import { rows, sqliteD1, type FakeD1 } from './support/sqlite';

describe('the situations', () => {
  const all = DAILY_SPOTS.map((s, day) => spotFrom(s, day));

  it('have a clear answer, and both answers come up equally often', () => {
    for (const s of all) expect(Math.abs(s.have - s.need)).toBeGreaterThan(4);
    for (const kind of ['draw', 'shove', 'catch', 'value']) {
      const [no, yes] = [0, 1].map((i) => all.filter((s) => s.kind === kind && s.best === s.options[i]).length);
      expect(Math.abs(no - yes)).toBeLessThanOrEqual(1);
    }
  });

  it('are worked out right', () => {
    const random = randomFrom(7);
    for (const s of DAILY_SPOTS.filter((_, i) => i % 13 === 0)) {
      if (s.kind === 'catch' || (s.kind === 'draw' && s.board.length === 3)) continue;
      const have = s.kind === 'shove' ? chancePreflop(s.hole, s.range!, 4_000, random) : chanceAgainst(s.hole, s.board, s.range!);
      expect(Math.abs(have - s.have)).toBeLessThan(s.kind === 'shove' ? 3 : 0.51);
    }
  });

  it('are played at a table where it is the player who decides, for the price the odds were worked out with', () => {
    for (const s of all) {
      expect(watchesFromSeat(s.replay)).toBe(0);
      const { state } = replayFrames(s.replay)[s.replay.actions.length - 1];
      expect(state.activeSeatIndex).toBe(0);
      expect(state.board).toEqual(s.board);
      const toCall = state.currentHighBet - state.seats[0]!.currentBet;
      expect(toCall).toBe(s.kind === 'value' ? 0 : s.price);
      expect(state.seats[0]!.stack).toBeGreaterThanOrEqual(s.price);
      if (s.kind !== 'value') {
        expect((100 * toCall) / (state.potTotal + toCall)).toBeCloseTo(priceOf(s).need, 5);
      }
    }
  });

  it('are explained in whole sentences, whatever the kind', () => {
    for (const s of all) {
      for (const chosen of s.options) {
        const { question, title, why } = dailyWords(s, chosen);
        for (const text of [question, title, why]) expect(text).toMatch(/^[A-ZÄÖÜ0-9].*[.?]$/);
        expect(title.startsWith('Richtig')).toBe(chosen === s.best);
        for (const text of [question, title, why]) expect(text).not.toMatch(/undefined|NaN|–|—/);
      }
    }
  });
});

describe('the answers', () => {
  const NOW = Date.UTC(2026, 11, 25, 20);
  const DAY = dayNumber(NOW);
  const { best, options } = spotOfDay(DAY);
  const wrong = options.find((o) => o !== best)!;
  const SITE = 'https://unit.invalid';
  const guest = 'browser-of-somebody-1';
  let db: FakeD1;
  const ask = (who: string | null, body?: unknown, headers: Record<string, string> = { Origin: SITE, 'Content-Type': 'application/json' }, now = NOW) =>
    handleDaily(new Request(`${SITE}/api/daily?visitor=${guest}`, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body), headers }), db, async () => who, now);
  const standing = async (...a: Parameters<typeof ask>) => (await ask(...a)).json() as Promise<DailyStanding>;

  beforeEach(() => {
    db = sqliteD1();
    for (const id of ['ana', 'ben', 'cem']) addAccount(db, id);
    const befriend = db.db.prepare(`INSERT INTO friends(id, account_id, other_key, state, since_ms, sim_name) VALUES (?, ?, ?, 'friend', 1, ?)`);
    befriend.run('1', 'ana', 'ben', null);
    befriend.run('2', 'ana', 'sim:mina', 'Mina');
  });

  it('tells how the others did only to somebody who has answered', async () => {
    await ask('ben', { day: DAY, answer: best });
    await ask('cem', { day: DAY, answer: wrong });
    expect(await standing('ana')).toEqual({ day: DAY, answer: null });
    expect(await standing('ana', { day: DAY, answer: wrong })).toEqual({ day: DAY, answer: wrong, all: { right: 1, of: 2 }, friends: { right: 1, of: 1 } });
    expect(await standing(null, { day: DAY, answer: best, visitor: guest })).toEqual({ day: DAY, answer: best, all: { right: 1, of: 3 } });
  });

  it('keeps the first answer of a day', async () => {
    await ask('ana', { day: DAY, answer: wrong });
    expect(await standing('ana', { day: DAY, answer: best })).toMatchObject({ answer: wrong });
  });

  it('refuses what is not allowed', async () => {
    const status = async (...a: Parameters<typeof ask>) => (await ask(...a)).status;
    expect(await status('ana', { day: DAY - 1, answer: best })).toBe(409);
    expect(await status('ana', { day: DAY, answer: options.includes('call') ? 'bet' : 'call' })).toBe(400);
    expect(await status(null, { day: DAY, answer: best })).toBe(400);
    expect(await status('ana', { day: DAY, answer: best }, { Origin: 'https://other.invalid', 'Content-Type': 'application/json' })).toBe(403);
    expect(await status('ana', { day: DAY, answer: best }, { Origin: SITE, 'Content-Type': 'text/plain' })).toBe(415);
  });

  it('go after five weeks, or with the account', async () => {
    const book = new DailyBook(db);
    await book.answer(DAY - KEPT_DAYS - 1, 'a:ana', 'fold', NOW);
    await book.answer(DAY, 'a:ben', best, NOW);
    await book.answer(DAY, 'a:ana', best, NOW);
    expect(rows(db.db, 'SELECT day, visitor FROM daily_answers ORDER BY visitor')).toEqual([{ day: DAY, visitor: 'a:ana' }, { day: DAY, visitor: 'a:ben' }]);
    await db.batch(forgetDaily(db, 'ana'));
    expect(rows(db.db, 'SELECT visitor FROM daily_answers')).toEqual([{ visitor: 'a:ben' }]);
  });
});
