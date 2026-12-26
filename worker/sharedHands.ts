/**
 * Shared hands from the outside. Whoever has the link may watch one:
 *   GET    /api/hands/<id>[?visitor=<random id of a guest's browser>]     -> SharedHand
 *   POST   /api/hands/<id>/sticker {sticker: <id> | null, visitor?}        -> SharedHand
 *   DELETE /api/hands/<id> {key?}                                          -> { ok }   (its account, or a guest with the key)
 *   GET    /api/hands/week                                                 -> { hand: WeekHand | null }, signed in only
 * A hand is written by the table it was played at (party/table/keptHands.ts), never from here.
 */
import { ACCOUNT_UNREACHABLE, json, readJson } from '../party/http';
import type { D1Like } from '../party/persistence/ingest';
import { stickerById } from '../shared/cosmetics/loadout';
import { HAND_ID } from '../shared/replay/sharedHand';
import { D1HandShelf } from './handShelf';
import { logFailure } from './logFailure';
import { PushBook } from './push';
import { visitorKey } from './visitor';

const fail = (code: string, status: number) => json({ error: code }, status);

/** `signedIn`: account id of the cookie, null for a guest, ACCOUNT_UNREACHABLE when nobody knows. `later`: work that outlives the answer. */
export async function handleHands(request: Request, db: D1Like | undefined, signedIn: () => Promise<string | null>, later: (work: Promise<unknown>) => void = () => undefined, push?: PushBook): Promise<Response> {
  if (!db) return fail('HANDS_OFF', 404);
  const url = new URL(request.url);
  const [id, action, ...more] = url.pathname.slice('/api/hands/'.length).split('/');
  const { method } = request;
  try {
    const account = await signedIn();
    if (account === ACCOUNT_UNREACHABLE) return fail('SERVER_ERROR', 503);
    const shelf = new D1HandShelf(db);
    if (id === 'week' && !action) {
      if (method !== 'GET') return fail('METHOD_NOT_ALLOWED', 405);
      return account ? json({ hand: await shelf.week(account, Date.now()) }) : fail('SIGNED_OUT', 401);
    }
    if (!HAND_ID.test(id) || more.length || (action && action !== 'sticker')) return fail('NOT_FOUND', 404);
    const show = async (visitor: string | null) => {
      const hand = await shelf.get(id, account, visitor, Date.now());
      return hand ? json(hand) : fail('GONE', 410);
    };
    if (method === 'GET' && !action) return await show(visitorKey(account, url.searchParams.get('visitor')));

    if (request.headers.get('Origin') !== url.origin) return fail('BAD_ORIGIN', 403);
    if (!(request.headers.get('Content-Type') ?? '').includes('application/json')) return fail('BAD_REQUEST', 415);
    const body = await readJson(request.body, 512);
    if (!body || typeof body !== 'object') return fail('BAD_REQUEST', 400);
    const { sticker, visitor: guest, key } = body as Record<string, unknown>;
    if (method === 'DELETE' && !action) {
      return (await shelf.remove(id, { account, key: typeof key === 'string' && HAND_ID.test(key) ? key : null })) ? json({ ok: true }) : fail('NOT_YOURS', 403);
    }
    if (method !== 'POST' || !action) return fail('METHOD_NOT_ALLOWED', 405);
    const visitor = visitorKey(account, guest);
    if (!visitor || (sticker !== null && !(typeof sticker === 'string' && stickerById(sticker)))) return fail('BAD_REQUEST', 400);
    if ((await shelf.stick(id, visitor, sticker, Date.now())) && sticker) later(shelf.tellSharer(id, visitor, push ?? new PushBook(db), Date.now()));
    return await show(visitor);
  } catch (err) {
    logFailure('hands_error', err, { route: action ? 'sticker' : 'hand', method });
    return fail('SERVER_ERROR', 503);
  }
}
