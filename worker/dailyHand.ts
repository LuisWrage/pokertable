/**
 * The hand of the day (shared/daily/dailySpot.ts). The server knows the day and the right answer; a browser only says
 * what it chose. The first answer of a day counts.
 *   GET  /api/daily[?visitor=<random id of a guest's browser>]   -> DailyStanding
 *   POST /api/daily {day, answer, visitor?}                      -> DailyStanding
 */
import { ACCOUNT_UNREACHABLE, json, readJson } from '../party/http';
import type { D1Like, D1PreparedLike } from '../party/persistence/ingest';
import { spotOfDay, type DailyAnswer, type DailyStanding } from '../shared/daily/dailySpot';
import { dayNumber } from '../shared/utils/germanTime';
import { logFailure } from './logFailure';
import { visitorKey } from './visitor';

/** Answers of older days are deleted. */
export const KEPT_DAYS = 35;

type Count = { right: number; of: number };

export class DailyBook {
  constructor(private readonly db: D1Like) {}

  async answer(day: number, visitor: string, answer: DailyAnswer, now: number): Promise<void> {
    await this.db.batch([
      this.db.prepare('DELETE FROM daily_answers WHERE day < ?1').bind(day - KEPT_DAYS),
      this.db.prepare('INSERT INTO daily_answers(day, visitor, answer, correct, at_ms) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT DO NOTHING')
        .bind(day, visitor, answer, answer === spotOfDay(day).best ? 1 : 0, now),
    ]);
  }

  /** How the others did is told only to somebody who has answered. */
  async standing(day: number, visitor: string | null, account: string | null): Promise<DailyStanding> {
    const own = visitor && (await this.db.prepare('SELECT answer FROM daily_answers WHERE day = ?1 AND visitor = ?2').bind(day, visitor).first<{ answer: DailyAnswer }>());
    if (!own) return { day, answer: null };
    const count = async (where: string, ...more: string[]): Promise<Count> =>
      (await this.db.prepare(`SELECT coalesce(sum(correct), 0) AS "right", count(*) AS "of" FROM daily_answers WHERE day = ?1 AND visitor <> ?2 ${where}`).bind(day, visitor, ...more).first<Count>())!;
    const [all, friends] = await Promise.all([
      count(''),
      account ? count(`AND visitor IN (SELECT 'a:' || other_key FROM friends WHERE account_id = ?3 AND state = 'friend')`, account) : undefined,
    ]);
    return { day, answer: own.answer, all, ...(friends ? { friends } : {}) };
  }
}

const fail = (code: string, status: number) => json({ error: code }, status);

/** `signedIn`: account id of the cookie, null for a guest, ACCOUNT_UNREACHABLE when nobody knows. */
export async function handleDaily(request: Request, db: D1Like | undefined, signedIn: () => Promise<string | null>, now = Date.now()): Promise<Response> {
  if (!db) return fail('DAILY_OFF', 404);
  const url = new URL(request.url);
  const { method } = request;
  const today = dayNumber(now);
  try {
    if (method !== 'GET' && method !== 'POST') return fail('METHOD_NOT_ALLOWED', 405);
    const account = await signedIn();
    if (account === ACCOUNT_UNREACHABLE) return fail('SERVER_ERROR', 503);
    const book = new DailyBook(db);
    if (method === 'GET') return json(await book.standing(today, visitorKey(account, url.searchParams.get('visitor')), account));

    if (request.headers.get('Origin') !== url.origin) return fail('BAD_ORIGIN', 403);
    if (!(request.headers.get('Content-Type') ?? '').includes('application/json')) return fail('BAD_REQUEST', 415);
    const { day, answer, visitor: guest } = ((await readJson(request.body, 512)) ?? {}) as Record<string, unknown>;
    const visitor = visitorKey(account, guest);
    // Somebody who opened the page before midnight answers yesterday's hand.
    if (day !== today) return fail('OTHER_DAY', 409);
    const chosen = spotOfDay(today).options.find((o) => o === answer);
    if (!visitor || !chosen) return fail('BAD_REQUEST', 400);
    await book.answer(today, visitor, chosen, now);
    return json(await book.standing(today, visitor, account));
  } catch (err) {
    logFailure('daily_error', err, { method });
    return fail('SERVER_ERROR', 503);
  }
}

/** For an account that is deleted. */
export const forgetDaily = (db: D1Like, accountId: string): D1PreparedLike[] => [
  db.prepare(`DELETE FROM daily_answers WHERE visitor = 'a:' || ?1`).bind(accountId),
];
