/**
 * Signing in from the iOS app. Its pages are not of this site, so no cookie reaches them: the app keeps the token of its
 * session itself and sends it as a bearer, which appDoor.ts turns into the session everything else knows.
 *   POST /api/account/app/ticket                -> { ticket }         for a socket (appTickets.ts)
 *   POST /api/account/app/link                  -> { ticket }         to add a provider to the account
 *   POST /api/account/app/token {code, verifier} -> { token, result }
 *   POST /api/account/app/apple {identityToken, authorizationCode, nonce, name?, link?} -> { token, result }
 * `token` is null when nobody was signed in; `result` then says why.
 *
 * Google and Discord open in a browser the system lends the app:
 *   GET /api/account/oauth/<p>/start?app=1&challenge=<S256>[&link=<ticket>]
 * The callback sends that browser to pokerclub://konto?ergebnis=<result>[&code=<code>]. Up to there nothing is written to an
 * account: only the app that holds the verifier of the challenge can use the code. So a player who is lured into somebody
 * else's sign-in neither lands in a strange account nor gives one of their providers away to it.
 *
 * Needs migration 0016. The states of the app begin with APP_STATE and have a table of their own, so the sign-in of the
 * pages works without it.
 */
import { json } from '../party/http';
import type { D1Like, D1PreparedLike } from '../party/persistence/ingest';
import { APP_SCHEME } from '../shared/app/contract';
import { appleIdentity, appleSignIn, type AppleSignInEnv } from './appleSignIn';
import { newTicket, redeemTicket } from './appTickets';
import { type Bytes, pkceChallenge, randomKey, sha256 } from './encoding';
import { logFailure } from './logFailure';
import { consentPage, credentials, fetchIdentity, type FetchLike, type Identity, type ProviderEnv, type ProviderId } from './providers';
import { accountOf, admission, cleanName, cookie, cookieName, type Ctx, holderOf, MAX_OPEN_STATES, newSession, readCookie, sessionAccount, type SignInResult, STATE_COOKIE, STATE_TTL_MS } from './sessions';

/** No state of the pages holds a dot. */
export const APP_STATE = 'app.';
const CODE_TTL_MS = 2 * 60 * 1000;
/** What the hash of a PKCE verifier looks like. */
const CHALLENGE = /^[\w-]{43}$/;
const VERIFIER = /^[\w.~-]{43,128}$/;

type Json = Record<string, unknown>;
type Result = SignInResult | 'abgebrochen' | 'vergeben' | 'fehler' | 'aus' | 'abgemeldet';

const fail = (code: string, status: number) => json({ error: code }, status);
const short = (value: unknown, most: number): value is string => typeof value === 'string' && value.length > 0 && value.length <= most;

export const logSignIn = (provider: string, result: SignInResult) =>
  console.log(JSON.stringify({ evt: 'account_signin', provider, kind: { neu: 'new', angemeldet: 'login', verbunden: 'link' }[result] }));

/* ------------------------------------------------------------------ in the lent browser */

function backToApp(c: Ctx, ergebnis: Result, code?: string): Response {
  const said = new URLSearchParams({ ergebnis, ...(code ? { code } : {}) });
  return new Response(null, { status: 302, headers: {
    Location: `${APP_SCHEME}://konto?${said}`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Set-Cookie': cookie(STATE_COOKIE, null, c.secure, 0),
  } });
}

/** Whatever goes wrong, the player gets back into the app. */
async function orBack(c: Ctx, work: () => Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (err) {
    logFailure('app_signin_failed', err);
    return backToApp(c, 'fehler');
  }
}

/** The expired rows go, and beyond MAX_OPEN_STATES the oldest. */
const makeRoom = (db: D1Like, table: 'app_sign_ins' | 'app_codes', now: number): D1PreparedLike[] => [
  db.prepare(`DELETE FROM ${table} WHERE expires_ms <= ?1`).bind(now),
  db.prepare(`DELETE FROM ${table} WHERE rowid IN (SELECT rowid FROM ${table} ORDER BY expires_ms DESC LIMIT -1 OFFSET ?1)`).bind(MAX_OPEN_STATES - 1),
];

export const appStart = (c: Ctx, env: ProviderEnv, url: URL, p: ProviderId): Promise<Response> => orBack(c, async () => {
  const cred = credentials(env, p);
  if (!cred) return backToApp(c, 'aus');
  const challenge = url.searchParams.get('challenge');
  if (!challenge || !CHALLENGE.test(challenge)) return backToApp(c, 'fehler');
  const link = url.searchParams.get('link');
  const linked = link === null ? null : await redeemTicket(c.db, 'link', link, c.now);
  if (link !== null && !linked) return backToApp(c, 'abgemeldet');
  const state = APP_STATE + randomKey();
  const verifier = randomKey(32);
  await c.db.batch([
    ...makeRoom(c.db, 'app_sign_ins', c.now),
    c.db.prepare('INSERT INTO app_sign_ins(state_hash, provider, verifier, challenge, session_hash, expires_ms) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
      .bind(await sha256(state), p, verifier, challenge, linked?.session ?? null, c.now + STATE_TTL_MS),
  ]);
  return new Response(null, { status: 302, headers: {
    Location: await consentPage(env, p, cred, c.origin, state, verifier), 'Cache-Control': 'no-store', 'Set-Cookie': cookie(STATE_COOKIE, state, c.secure, STATE_TTL_MS),
  } });
});

interface SignInRow { provider: string; verifier: string; challenge: string; session_hash: ArrayLike<number> | null; expires_ms: number }

export const appCallback = (c: Ctx, env: ProviderEnv, request: Request, url: URL, p: ProviderId, f: FetchLike): Promise<Response> => orBack(c, async () => {
  const state = url.searchParams.get('state')!;
  const code = url.searchParams.get('code');
  // The state must be the one this browser started with (cookie), and is used once.
  if (state.length > 64 || readCookie(request, cookieName(c.secure, STATE_COOKIE)) !== state) return backToApp(c, 'fehler');
  const row = await c.db.prepare('DELETE FROM app_sign_ins WHERE state_hash = ?1 RETURNING provider, verifier, challenge, session_hash, expires_ms')
    .bind(await sha256(state)).first<SignInRow>();
  if (!row || row.provider !== p || row.expires_ms <= c.now) return backToApp(c, 'fehler');
  if (!code) return backToApp(c, 'abgebrochen');
  const cred = credentials(env, p);
  if (!cred) return backToApp(c, 'aus');
  const session = row.session_hash && Uint8Array.from(row.session_hash);
  const linkTo = session && (await accountOf(c.db, session, c.now));
  if (session && !linkTo) return backToApp(c, 'abgemeldet');
  let identity: Identity;
  try {
    identity = await fetchIdentity(f, env, p, cred, code, c.origin, row.verifier);
  } catch (err) {
    logFailure('account_provider_failed', err, { provider: p });
    return backToApp(c, 'fehler');
  }
  const holder = await holderOf(c.db, p, identity.subject);
  if (linkTo && holder && holder !== linkTo) return backToApp(c, 'vergeben');
  const handOver = randomKey(32);
  await c.db.batch([
    ...makeRoom(c.db, 'app_codes', c.now),
    c.db.prepare('INSERT INTO app_codes(code_hash, challenge, provider, subject, name, session_hash, expires_ms) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
      .bind(await sha256(handOver), row.challenge, p, identity.subject, cleanName(identity.name), session, c.now + CODE_TTL_MS),
  ]);
  return backToApp(c, linkTo ? 'verbunden' : holder ? 'angemeldet' : 'neu', handOver);
});

/* ------------------------------------------------------------------ from the app itself */

/** `request` came through the door of the app, `action` is what follows /api/account/app/. */
export async function handleAppAccount(c: Ctx, env: AppleSignInEnv, request: Request, action: string, body: Json, f: FetchLike): Promise<Response> {
  switch (action) {
    case 'ticket':
    case 'link': {
      const own = await sessionAccount(request, c.secure, c.db, c.now);
      return own ? json({ ticket: await newTicket(c.db, action === 'link' ? 'link' : 'socket', own.hash, c.now) }) : fail('SIGNED_OUT', 401);
    }
    case 'token': return await redeemCode(c, request, body);
    case 'apple': return await withApple(c, env, request, body, f);
    default: return fail('NOT_FOUND', 404);
  }
}

interface CodeRow { challenge: string; provider: string; subject: string; name: string; session_hash: ArrayLike<number> | null; expires_ms: number }

async function redeemCode(c: Ctx, request: Request, { code, verifier }: Json): Promise<Response> {
  if (typeof code !== 'string' || !CHALLENGE.test(code) || typeof verifier !== 'string' || !VERIFIER.test(verifier)) return fail('BAD_REQUEST', 400);
  const row = await c.db.prepare('DELETE FROM app_codes WHERE code_hash = ?1 RETURNING challenge, provider, subject, name, session_hash, expires_ms')
    .bind(await sha256(code)).first<CodeRow>();
  if (!row || row.expires_ms <= c.now || row.challenge !== (await pkceChallenge(verifier))) return fail('BAD_CODE', 400);
  return await enter(c, request, row.provider, row, row.session_hash && Uint8Array.from(row.session_hash));
}

async function withApple(c: Ctx, env: AppleSignInEnv, request: Request, body: Json, f: FetchLike): Promise<Response> {
  const app = appleSignIn(env);
  if (!app) return fail('APPLE_OFF', 404);
  const { identityToken, authorizationCode, nonce, name, link } = body;
  if (!short(identityToken, 8192) || !short(authorizationCode, 1024) || !short(nonce, 128)) return fail('BAD_REQUEST', 400);
  const own = link === true ? await sessionAccount(request, c.secure, c.db, c.now) : null;
  if (link === true && !own) return fail('SIGNED_OUT', 401);
  let apple: Awaited<ReturnType<typeof appleIdentity>>;
  try {
    apple = await appleIdentity(f, app, { identityToken, authorizationCode, nonce }, c.now);
  } catch (err) {
    logFailure('account_provider_failed', err, { provider: 'apple' });
    return fail('APPLE_REFUSED', 400);
  }
  const { subject, refreshToken } = apple;
  return await enter(c, request, 'apple', { subject, name: cleanName(name) }, own?.hash ?? null, (accountId) => [
    c.db.prepare(`INSERT INTO apple_grants(subject, account_id, refresh_token, at_ms) VALUES (?1, ?2, ?3, ?4)
      ON CONFLICT(subject) DO UPDATE SET account_id = excluded.account_id, refresh_token = excluded.refresh_token, at_ms = excluded.at_ms`)
      .bind(subject, accountId, refreshToken, c.now),
  ]);
}

/** Signs in, or with `link` (hash of a session) adds the identity to the account of that session. `also`: what else is written with it. */
async function enter(c: Ctx, request: Request, provider: string, identity: Identity, link: Bytes | null, also: (accountId: string) => D1PreparedLike[] = () => []): Promise<Response> {
  const nobody = (result: Result) => json({ token: null, result });
  const linkTo = link && (await accountOf(c.db, link, c.now));
  if (link && !linkTo) return nobody('abgemeldet');
  const entry = await admission(c.db, c.now, provider, identity, linkTo);
  if (entry === 'vergeben') return nobody('vergeben');
  // Whoever adds a provider is signed in already and stays in that session.
  const own = link && (await sessionAccount(request, c.secure, c.db, c.now));
  const stays = own && own.hash.every((byte, i) => byte === link[i]) ? own.token : null;
  const session = stays ? null : await newSession(c.db, entry.accountId, c.now);
  try {
    await c.db.batch([
      ...entry.stmts, ...also(entry.accountId),
      ...(session ? [session.stmt] : []),
      ...(session && link ? [c.db.prepare('UPDATE app_devices SET session_hash = ?2 WHERE session_hash = ?1').bind(link, session.hash)] : []),
    ]);
  } catch (err) {
    // Two parallel first sign-ins of the same person: the second one loses the identity race. Try again = signed in.
    logFailure('account_signin_failed', err, { provider });
    return nobody('fehler');
  }
  logSignIn(provider, entry.result);
  return json({ token: stays ?? session!.token, result: entry.result });
}

/* ------------------------------------------------------------------ what is left behind */

/** This database has not seen migration 0016. */
const withoutTables = (err: unknown) => err instanceof Error && err.message.includes('no such table');

/**
 * For an account that is deleted: the tokens Apple has to hear about, and the statements that take its traces out of the
 * tables of the app. They have to run before its sessions and identities go. Nothing on a database without these tables.
 */
export async function tracesOfApp(db: D1Like, accountId: string): Promise<{ appleTokens: string[]; stmts: D1PreparedLike[] }> {
  let appleTokens: string[];
  try {
    const { results } = await db.prepare('SELECT refresh_token FROM apple_grants WHERE account_id = ?1').bind(accountId).all<{ refresh_token: string }>();
    appleTokens = results.map((r) => r.refresh_token);
  } catch (err) {
    if (withoutTables(err)) return { appleTokens: [], stmts: [] };
    throw err;
  }
  const del = (sql: string) => db.prepare(sql).bind(accountId);
  const sessions = '(SELECT token_hash FROM sessions WHERE player_id = ?1)';
  return { appleTokens, stmts: [
    del('DELETE FROM apple_grants WHERE account_id = ?1'),
    del(`DELETE FROM app_devices WHERE visitor = 'a:' || ?1`),
    del(`DELETE FROM app_tickets WHERE session_hash IN ${sessions}`),
    del(`DELETE FROM app_sign_ins WHERE session_hash IN ${sessions}`),
    del(`DELETE FROM app_codes WHERE session_hash IN ${sessions} OR subject IN (SELECT subject_key FROM identities WHERE account_id = ?1)`),
  ] };
}

/** With the clock of the worker: whoever began to sign in and never finished is forgotten. Never throws. */
export async function forgetUnfinished(db: D1Like, now: number): Promise<void> {
  await db.batch(['app_sign_ins', 'app_codes', 'app_tickets'].map((table) => db.prepare(`DELETE FROM ${table} WHERE expires_ms <= ?1`).bind(now)))
    .catch((err: unknown) => withoutTables(err) || logFailure('app_sweep_failed', err));
}
