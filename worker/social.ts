/**
 * Everything the browser asks about other players, behind the session cookie:
 *   GET  /api/players/profile?me=1 | ?season=<name> | ?friend=<id> | ?table=<code>&player=<id>   -> { profile }, also for guests
 *   GET  /api/social/live        WebSocket: the state right away and whenever it changes, notes in between (`SocialPush`)
 *   GET  /api/social/state       -> { state }
 *   POST /api/social/friends/request {ref} | answer {id, yes} | remove {id}                      -> { state }
 *   POST /api/social/party/invite {id, table?, duel?} | answer {id, yes} | leave {} | drop {id} | go {table} -> { state }
 * 404 SOCIAL_OFF while accounts are off. Writing requests need the Origin of this site, like the account routes.
 */
import { ACCOUNT_HEADER, ACCOUNT_UNREACHABLE, json } from '../party/http';
import { accountsEnabled, type AccountEnv } from './accounts';
import { addressOf } from '../party/matchmaking/rateLimit';
import { logFailure } from './logFailure';
import { profileOf, readRef, type PlayersEnv } from './players';
import type { MatchEnv } from './matchDirectory';
import type { SocialHub } from './socialHub';

export type SocialEnv = MatchEnv & AccountEnv & { SocialHub?: DurableObjectNamespace<SocialHub> };

const fail = (code: string, status: number) => json({ error: code }, status);

/** `signedIn`: account id of the cookie, null for a guest, ACCOUNT_UNREACHABLE when nobody knows. */
export async function handleSocial(request: Request, env: SocialEnv, signedIn: () => Promise<string | null>): Promise<Response> {
  if (!accountsEnabled(env) || !env.SocialHub || !env.MatchDirectory) return fail('SOCIAL_OFF', 404);
  const url = new URL(request.url);
  const account = await signedIn();
  if (account === ACCOUNT_UNREACHABLE) return fail('SERVER_ERROR', 503);
  try {
    if (url.pathname === '/api/players/profile') return await profile(request, url, env, account);
    if (!account) return fail('SIGNED_OUT', 401);
    const live = url.pathname === '/api/social/live';
    if (live !== (request.headers.get('Upgrade')?.toLowerCase() === 'websocket')) return fail('NOT_FOUND', 404);
    if (live || request.method !== 'GET') {
      if (request.headers.get('Origin') !== url.origin) return fail('BAD_ORIGIN', 403);
      if (!live && !(request.headers.get('Content-Type') ?? '').includes('application/json')) return fail('BAD_REQUEST', 415);
    }
    const passed = new Request(request);
    passed.headers.set(ACCOUNT_HEADER, account);
    return await env.SocialHub.get(env.SocialHub.idFromName('global')).fetch(passed);
  } catch (err) {
    logFailure('social_error', err, { route: url.pathname });
    return fail('SERVER_ERROR', 500);
  }
}

/** The account is deleted: its party and its open pages go as well. Its rows are gone already, whatever happens here. */
export async function forgetSocially(env: SocialEnv, account: string): Promise<void> {
  try {
    await env.SocialHub?.get(env.SocialHub.idFromName('global')).forget(account);
  } catch (err) {
    logFailure('social_forget_failed', err);
  }
}

/** Somebody signed out: their open pages show nothing any more unless they are signed in on their own. */
export async function signedOutSocially(env: SocialEnv, account: string): Promise<void> {
  try {
    await env.SocialHub?.get(env.SocialHub.idFromName('global')).signedOut(account);
  } catch (err) {
    logFailure('social_sign_out_failed', err);
  }
}

async function profile(request: Request, url: URL, env: SocialEnv & PlayersEnv, account: string | null): Promise<Response> {
  if (request.method !== 'GET') return fail('METHOD_NOT_ALLOWED', 405);
  const ref = readRef(url.searchParams.has('me') ? 'me' : Object.fromEntries(url.searchParams));
  if (!ref) return fail('BAD_REQUEST', 400);
  const wait = await env.MatchDirectory?.get(env.MatchDirectory.idFromName('global')).chargeLook(addressOf(request.headers));
  if (wait) return json({ error: 'RATE_LIMITED' }, 429, { 'Retry-After': String(wait) });
  const found = await profileOf(env, ref, account, Date.now());
  return found ? json({ profile: found }) : fail('NOBODY', 410);
}
