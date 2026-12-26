/**
 * POST /api/chips/refill {id, tier, price} -> new chips for Ranking Points. Answers like GET /api/challenges, with the RP
 * that are left and the refill among the bookings. The same `id` sent again is not paid again. 409 REFILL_REFUSED: too few
 * RP, or more than the `price` the player saw. Nothing was taken then.
 */
import { ACCOUNT_UNREACHABLE, json, readJson } from '../party/http';
import { refillBooking } from '../shared/competitive/refill';
import { isTierId } from '../shared/competitive/tiers';
import { accountsEnabled, type AccountEnv } from './accounts';
import { logFailure } from './logFailure';
import { D1SeasonBook } from './seasonBook';

const fail = (code: string, status: number) => json({ error: code }, status);
const REFILL_ID = /^[\w-]{8,64}$/;

export async function handleRefill(request: Request, env: AccountEnv, signedIn: () => Promise<string | null>): Promise<Response> {
  if (!accountsEnabled(env)) return fail('ACCOUNTS_OFF', 404);
  if (request.method !== 'POST') return fail('METHOD_NOT_ALLOWED', 405);
  if (request.headers.get('Origin') !== new URL(request.url).origin) return fail('BAD_ORIGIN', 403);
  if (!(request.headers.get('Content-Type') ?? '').includes('application/json')) return fail('BAD_REQUEST', 415);
  const { id, tier, price } = ((await readJson(request.body, 512)) ?? {}) as Record<string, unknown>;
  if (typeof id !== 'string' || !REFILL_ID.test(id) || !isTierId(tier) || !Number.isSafeInteger(price)) return fail('BAD_REQUEST', 400);
  const account = await signedIn();
  if (account === ACCOUNT_UNREACHABLE) return fail('SERVER_ERROR', 503);
  if (!account) return fail('SIGNED_OUT', 401);
  try {
    const now = Date.now();
    // A single try: the player is waiting and asks again with the same id.
    const book = new D1SeasonBook(env.LEDGER_DB, []);
    if (!(await book.refill(account, refillBooking(id), tier, price as number, now))) return fail('REFILL_REFUSED', 409);
    return json(await book.view(account, now));
  } catch (err) {
    logFailure('refill_failed', err);
    return fail('SERVER_ERROR', 503);
  }
}
