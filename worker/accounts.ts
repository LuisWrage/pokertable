/**
 * Player accounts with Google / Discord sign-in (decision luis 21.12.2026). Everything lives in the global D1
 * (LEDGER_DB): migrations global/0008 to 0011 plus the account tables 0001 already had (players, accounts,
 * identities, sessions).
 *
 * Off unless ACCOUNTS = "on" (a Worker var) AND the LEDGER_DB binding exists: every /api/account/* path then answers
 * 404 ACCOUNTS_OFF and the client stays a guest. While they are on, the migrations have to be there before the code. A provider is
 * offered only when its client id and secret are set (Worker secrets GOOGLE_CLIENT_ID/SECRET, DISCORD_CLIENT_ID/SECRET).
 *
 * Routes. The session lives in an HttpOnly cookie, never in JS:
 *   GET    /api/account/me                         -> { account (null = guest), providers }
 *   PATCH  /api/account/me {name?, loadout?, intro?} -> { account }
 *   DELETE /api/account/me                         -> deletes the account, its sign-ins, sessions and devices
 *   POST   /api/account/guest {guest}              -> { account } moves this device's guest data in (see below)
 *   POST   /api/account/logout                     -> { ok } + cleared cookie
 *   GET    /api/account/oauth/<google|discord>/start[?link=1]  -> 302 to the provider (link=1: add it to the account)
 *   GET    /api/account/oauth/<google|discord>/callback        -> 302 back to /?konto=<result> + session cookie
 * The iOS app signs in on its own ways (appAccounts.ts), with Apple too when that is set up (appleSignIn.ts).
 * Every writing JSON request must carry this site's Origin header (CSRF); the cookie is SameSite=Lax. The OAuth
 * state is random, single-use, valid 10 minutes and bound to the browser by a second HttpOnly cookie; Google also
 * gets PKCE (S256).
 *
 * Guest migration (POST /guest, called by the client right after it comes back signed in): the device's guest ids
 * (match id, competitive profile id) are linked to the first account that claims them, and its old data is kept as
 * a snapshot (account_devices). The account adopts the guest's loadout when it still wears the default look, and
 * the guest's name when the account was created by this very sign-in (it then carries the provider's name).
 */
import type { D1Like, D1PreparedLike } from '../party/persistence/ingest';
import { json, readJson } from '../party/http';
import { KEEPSAKES } from '../shared/challenges/keepsakes';
import { sanitizeLoadout, type CosmeticLoadout } from '../shared/cosmetics/loadout';
import { INTRO_HANDS, type IntroProgress } from '../shared/croupier/intro';
import { forgetFriends } from './friendBook';
import { forgetEvenings } from './evenings';
import { forgetHands } from './handShelf';
import { logFailure } from './logFailure';
import { forgetPush } from './push';
import { appCallback, APP_STATE, appStart, handleAppAccount, logSignIn, tracesOfApp } from './appAccounts';
import { appleSignIn, revokeApple, type AppleSignInEnv } from './appleSignIn';
import { randomKey } from './encoding';
import { configuredProviders, consentPage, credentials, fetchIdentity, isProvider, type FetchLike, type Identity, type ProviderEnv, type ProviderId } from './providers';
import { admission, cleanName, cookie, cookieName, MAX_OPEN_STATES, newSession, readCookie, SESSION_TTL_MS, sessionAccount, STATE_COOKIE, STATE_TTL_MS, type Ctx } from './sessions';

export interface AccountEnv extends ProviderEnv, AppleSignInEnv {
  LEDGER_DB?: D1Like;
  /** "on" enables the routes; they need the global migrations 0008 to 0011. */
  ACCOUNTS?: string;
}

/** A fresh account takes the guest's name only within this window after its creation. */
export const FRESH_ACCOUNT_MS = 15 * 60 * 1000;
const MAX_BODY_BYTES = 16 * 1024;
const MAX_SNAPSHOT_BYTES = 4096;
const GUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;

type Json = Record<string, unknown>;

interface AccountView {
  id: string;
  name: string;
  loadout: CosmeticLoadout;
  /** How far this player is with learning the game. */
  intro: IntroProgress;
  /** Providers this account can sign in with. */
  logins: Array<ProviderId | 'apple'>;
  createdMs: number;
}

interface GuestCarry {
  matchId?: string;
  competitiveId?: string;
  name?: string;
  loadout?: CosmeticLoadout;
  /** Raw JSON of the guest's competitive profile, kept as a snapshot only (never trusted for balances). */
  profile?: string;
}

/* ------------------------------------------------------------------ small helpers */

const fail = (code: string, status: number) => json({ error: code }, status);

/** Reads the guest carry defensively: anything malformed is simply left out. */
function parseGuest(raw: unknown): GuestCarry {
  if (!raw || typeof raw !== 'object') return {};
  const g = raw as Json;
  const out: GuestCarry = {};
  if (typeof g.matchId === 'string' && GUEST_ID.test(g.matchId)) out.matchId = g.matchId;
  if (typeof g.competitiveId === 'string' && GUEST_ID.test(g.competitiveId)) out.competitiveId = g.competitiveId;
  const name = cleanName(g.name);
  if (name) out.name = name;
  if (g.loadout && typeof g.loadout === 'object') {
    const l = sanitizeLoadout(g.loadout, KEEPSAKES);
    if (Object.keys(l).length) out.loadout = l;
  }
  if (g.profile && typeof g.profile === 'object') {
    const s = JSON.stringify(g.profile);
    if (s.length <= MAX_SNAPSHOT_BYTES) out.profile = s;
  }
  return out;
}

/** The learning progress a device reports, or null when it is none. */
function readIntro(raw: unknown): IntroProgress | null {
  const { hands, understood } = (raw ?? {}) as Partial<IntroProgress>;
  if (!Number.isSafeInteger(hands) || hands! < 0 || typeof understood !== 'boolean') return null;
  return { hands: Math.min(INTRO_HANDS, hands!), understood };
}

/* ------------------------------------------------------------------ store */

async function accountView(db: D1Like, id: string): Promise<AccountView | null> {
  const row = await db.prepare(`SELECT p.id, p.display_name AS name, p.created_ms AS created,
      (SELECT loadout FROM account_loadouts WHERE account_id = p.id) AS loadout,
      (SELECT hands FROM account_intro WHERE account_id = p.id) AS hands,
      (SELECT understood FROM account_intro WHERE account_id = p.id) AS understood,
      (SELECT group_concat(provider) FROM identities WHERE account_id = p.id) AS logins
    FROM accounts a JOIN players p ON p.id = a.player_id WHERE a.player_id = ?1`).bind(id)
    .first<{ id: string; name: string; created: number; loadout: string | null; hands: number | null; understood: number | null; logins: string | null }>();
  if (!row) return null;
  let loadout: CosmeticLoadout = {};
  try {
    loadout = sanitizeLoadout(row.loadout ? JSON.parse(row.loadout) : {}, KEEPSAKES);
  } catch (err) {
    logFailure('account_loadout_unreadable', err); // the account still opens, with the default look
  }
  const logins = (row.logins ?? '').split(',').filter((p) => p === 'apple' || isProvider(p)).sort();
  const intro = { hands: Math.min(INTRO_HANDS, row.hands ?? 0), understood: row.understood === 1 };
  return { id: row.id, name: row.name, loadout, intro, logins, createdMs: row.created };
}

/** Links the device's guest ids, adopts its loadout (default look only) and, for a fresh account, its name. */
function guestStatements(db: D1Like, now: number, accountId: string, guest: GuestCarry): D1PreparedLike[] {
  const out: D1PreparedLike[] = [];
  const snapshot = JSON.stringify({ name: guest.name ?? null, loadout: guest.loadout ?? null, profile: guest.profile ? JSON.parse(guest.profile) : null });
  const link = (guestId: string, kind: 'match' | 'competitive', withSnapshot: boolean) =>
    db.prepare(`INSERT INTO account_devices(guest_id, account_id, kind, snapshot, linked_ms) VALUES (?1, ?2, ?3, ?4, ?5)
      ON CONFLICT(guest_id) DO NOTHING`).bind(guestId, accountId, kind, withSnapshot ? snapshot : null, now);
  if (guest.name) {
    // Only a brand-new account (no device moved in yet) takes the guest's poker name over the provider's.
    out.push(db.prepare(`UPDATE players SET display_name = ?2 WHERE id = ?1 AND created_ms > ?3
      AND NOT EXISTS (SELECT 1 FROM account_devices WHERE account_id = ?1)`).bind(accountId, guest.name, now - FRESH_ACCOUNT_MS));
  }
  if (guest.matchId) out.push(link(guest.matchId, 'match', true));
  if (guest.competitiveId) out.push(link(guest.competitiveId, 'competitive', !guest.matchId));
  if (guest.loadout) {
    out.push(db.prepare(`UPDATE account_loadouts SET loadout = ?2, updated_ms = ?3 WHERE account_id = ?1 AND loadout = '{}'`)
      .bind(accountId, JSON.stringify(guest.loadout), now));
  }
  return out;
}

/* ------------------------------------------------------------------ routes */

async function readBody(request: Request): Promise<Json | null> {
  const parsed = await readJson(request.body, MAX_BODY_BYTES);
  if (parsed === undefined) return {};
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Json) : null;
}

export function accountsEnabled(env: AccountEnv): env is AccountEnv & { LEDGER_DB: D1Like } {
  return env.ACCOUNTS === 'on' && !!env.LEDGER_DB;
}

/** Whoever else knows the account hears that it is gone, or that one of its sign-ins ended. */
export interface AccountEvents {
  deleted(accountId: string): Promise<void>;
  signedOut(accountId: string): Promise<void>;
}
const NOBODY_ELSE: AccountEvents = { deleted: async () => {}, signedOut: async () => {} };

/** `app`: the request came through the door of the iOS app (appDoor.ts). */
export async function handleAccount(request: Request, env: AccountEnv, now = Date.now(), f: FetchLike = fetch,
  events: AccountEvents = NOBODY_ELSE, app = false): Promise<Response> {
  if (!accountsEnabled(env)) return fail('ACCOUNTS_OFF', 404);
  const url = new URL(request.url);
  const c: Ctx = { db: env.LEDGER_DB, now, secure: url.protocol === 'https:', origin: url.origin };
  const route = url.pathname.slice('/api/account/'.length);
  const method = request.method;
  try {
    const oauth = /^oauth\/([a-z]+)\/(start|callback)$/.exec(route);
    if (oauth) {
      if (method !== 'GET' || !isProvider(oauth[1])) return fail('NOT_FOUND', 404);
      // A sign-in for the app runs in a browser as well, but ends in the app and never touches this browser's session.
      if (oauth[2] === 'start') return url.searchParams.get('app') === '1' ? await appStart(c, env, url, oauth[1]) : await oauthStart(c, env, request, url, oauth[1]);
      return url.searchParams.get('state')?.startsWith(APP_STATE) ? await appCallback(c, env, request, url, oauth[1], f) : await oauthCallback(c, env, request, url, oauth[1], f);
    }
    if (method !== 'GET') {
      // CSRF: a writing request has to come from this site's own pages, as JSON.
      if (request.headers.get('Origin') !== url.origin) return fail('BAD_ORIGIN', 403);
      if (!(request.headers.get('Content-Type') ?? '').includes('application/json')) return fail('BAD_REQUEST', 415);
    }
    const body = method === 'GET' ? {} : await readBody(request);
    if (!body) return fail('BAD_REQUEST', 400);
    if (app && method === 'POST' && route.startsWith('app/')) return await handleAppAccount(c, env, request, route.slice(4), body, f);
    switch (`${method} ${route}`) {
      case 'GET me': return await me(c, env, request, app);
      case 'PATCH me': return await patchMe(c, request, body);
      case 'DELETE me': return await deleteMe(c, env, request, events, f);
      case 'POST guest': return await claimGuest(c, request, body);
      case 'POST logout': return await logout(c, request, events, app);
      default: return fail('NOT_FOUND', 404);
    }
  } catch (err) {
    logFailure('account_error', err, { route });
    return fail('SERVER_ERROR', 500);
  }
}

async function me(c: Ctx, env: AccountEnv, request: Request, app: boolean): Promise<Response> {
  const s = await sessionAccount(request, c.secure, c.db, c.now);
  return json({ account: s ? await accountView(c.db, s.id) : null, providers: [...configuredProviders(env), ...(app && appleSignIn(env) ? ['apple'] : [])] });
}

async function patchMe(c: Ctx, request: Request, body: Json): Promise<Response> {
  const s = await sessionAccount(request, c.secure, c.db, c.now);
  if (!s) return fail('SIGNED_OUT', 401);
  const stmts: D1PreparedLike[] = [];
  if (body.name !== undefined) {
    const name = cleanName(body.name);
    if (!name) return fail('BAD_NAME', 400);
    stmts.push(c.db.prepare('UPDATE players SET display_name = ?2 WHERE id = ?1').bind(s.id, name));
  }
  if (body.loadout !== undefined) {
    if (!body.loadout || typeof body.loadout !== 'object') return fail('BAD_LOADOUT', 400);
    stmts.push(c.db.prepare('UPDATE account_loadouts SET loadout = ?2, updated_ms = ?3 WHERE account_id = ?1')
      .bind(s.id, JSON.stringify(sanitizeLoadout(body.loadout, KEEPSAKES)), c.now));
  }
  if (body.intro !== undefined) {
    const intro = readIntro(body.intro);
    if (!intro) return fail('BAD_INTRO', 400);
    // Several devices report on their own: whoever is further ahead counts.
    stmts.push(c.db.prepare(`INSERT INTO account_intro(account_id, hands, understood, updated_ms) VALUES (?1, ?2, ?3, ?4)
      ON CONFLICT(account_id) DO UPDATE SET hands = max(hands, excluded.hands),
        understood = max(understood, excluded.understood), updated_ms = excluded.updated_ms`)
      .bind(s.id, intro.hands, intro.understood ? 1 : 0, c.now));
  }
  if (stmts.length) await c.db.batch(stmts);
  return json({ account: await accountView(c.db, s.id) });
}

async function claimGuest(c: Ctx, request: Request, body: Json): Promise<Response> {
  const s = await sessionAccount(request, c.secure, c.db, c.now);
  if (!s) return fail('SIGNED_OUT', 401);
  const stmts = guestStatements(c.db, c.now, s.id, parseGuest(body.guest));
  if (stmts.length) await c.db.batch(stmts);
  return json({ account: await accountView(c.db, s.id) });
}

async function deleteMe(c: Ctx, env: AccountEnv, request: Request, events: AccountEvents, f: FetchLike): Promise<Response> {
  const s = await sessionAccount(request, c.secure, c.db, c.now);
  if (!s) return fail('SIGNED_OUT', 401);
  const del = (sql: string) => c.db.prepare(sql).bind(s.id);
  const { appleTokens, stmts } = await tracesOfApp(c.db, s.id);
  await c.db.batch([
    ...stmts,
    del('DELETE FROM oauth_states WHERE account_id = ?1'),
    del('DELETE FROM sessions WHERE player_id = ?1'),
    del('DELETE FROM identities WHERE account_id = ?1'),
    del('DELETE FROM account_devices WHERE account_id = ?1'),
    del('DELETE FROM account_loadouts WHERE account_id = ?1'),
    del('DELETE FROM account_intro WHERE account_id = ?1'),
    del('DELETE FROM account_seasons WHERE account_id = ?1'),
    ...forgetFriends(c.db, s.id),
    ...forgetHands(c.db, s.id),
    del(`DELETE FROM daily_answers WHERE visitor = 'a:' || ?1`),
    ...forgetEvenings(c.db, s.id),
    ...forgetPush(c.db, s.id),
    del('DELETE FROM accounts WHERE player_id = ?1'),
    del('DELETE FROM players WHERE id = ?1'),
  ]);
  console.log(JSON.stringify({ evt: 'account_deleted' }));
  await events.deleted(s.id);
  // Apple wants to hear that the account is gone. It is, whatever Apple answers.
  await Promise.all(appleTokens.map((token) => revokeApple(f, env, token, c.now)));
  return json({ ok: true }, 200, { 'Set-Cookie': cookie('pt_session', null, c.secure, 0) });
}

async function logout(c: Ctx, request: Request, events: AccountEvents, app: boolean): Promise<Response> {
  const s = await sessionAccount(request, c.secure, c.db, c.now);
  if (s) {
    const revoke = c.db.prepare('UPDATE sessions SET revoked_ms = ?2 WHERE token_hash = ?1').bind(s.hash, c.now);
    // The iPhone hears nothing about this account any more, even when it never comes to say so itself.
    if (app) await c.db.batch([revoke, c.db.prepare('DELETE FROM app_devices WHERE session_hash = ?1').bind(s.hash)]);
    else await revoke.run();
    await events.signedOut(s.id);
  }
  return json({ ok: true }, 200, { 'Set-Cookie': cookie('pt_session', null, c.secure, 0) });
}

/* ------------------------------------------------------------------ OAuth */

function backToLobby(c: Ctx, result: string, cookies: string[] = []): Response {
  const headers = new Headers({ Location: `${c.origin}/?konto=${encodeURIComponent(result)}`, 'Cache-Control': 'no-store' });
  for (const ck of [...cookies, cookie(STATE_COOKIE, null, c.secure, 0)]) headers.append('Set-Cookie', ck);
  return new Response(null, { status: 302, headers });
}

async function oauthStart(c: Ctx, env: AccountEnv, request: Request, url: URL, p: ProviderId): Promise<Response> {
  const cred = credentials(env, p);
  if (!cred) return backToLobby(c, 'aus');
  let accountId: string | null = null;
  if (url.searchParams.get('link') === '1') {
    const s = await sessionAccount(request, c.secure, c.db, c.now);
    if (!s) return backToLobby(c, 'abgemeldet');
    accountId = s.id;
  }
  await c.db.prepare('DELETE FROM oauth_states WHERE expires_ms <= ?1').bind(c.now).run();
  await c.db.prepare('DELETE FROM oauth_states WHERE id IN (SELECT id FROM oauth_states ORDER BY expires_ms DESC LIMIT -1 OFFSET ?1)')
    .bind(MAX_OPEN_STATES - 1).run();
  const state = randomKey();
  const verifier = randomKey(32);
  await c.db.prepare('INSERT INTO oauth_states(id, provider, verifier, account_id, created_ms, expires_ms) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(state, p, verifier, accountId, c.now, c.now + STATE_TTL_MS).run();
  return new Response(null, {
    status: 302,
    headers: { Location: await consentPage(env, p, cred, c.origin, state, verifier), 'Cache-Control': 'no-store', 'Set-Cookie': cookie(STATE_COOKIE, state, c.secure, STATE_TTL_MS) },
  });
}

interface StateRow { provider: string; verifier: string; account_id: string | null; expires_ms: number }

async function oauthCallback(c: Ctx, env: AccountEnv, request: Request, url: URL, p: ProviderId, f: FetchLike): Promise<Response> {
  const state = url.searchParams.get('state');
  const code = url.searchParams.get('code');
  // The state must be the one this browser started with (cookie), and is used once.
  if (!state || state.length > 64 || readCookie(request, cookieName(c.secure, STATE_COOKIE)) !== state) return backToLobby(c, 'fehler');
  const row = await c.db.prepare('DELETE FROM oauth_states WHERE id = ?1 RETURNING provider, verifier, account_id, expires_ms')
    .bind(state).first<StateRow>();
  if (!row || row.provider !== p || row.expires_ms <= c.now) return backToLobby(c, 'fehler');
  if (!code) return backToLobby(c, 'abgebrochen'); // the player said no at the provider
  if (row.account_id && (await sessionAccount(request, c.secure, c.db, c.now))?.id !== row.account_id) return backToLobby(c, 'abgemeldet');
  const cred = credentials(env, p);
  if (!cred) return backToLobby(c, 'aus');
  let identity: Identity;
  try {
    identity = await fetchIdentity(f, env, p, cred, code, c.origin, row.verifier);
  } catch (err) {
    logFailure('account_provider_failed', err, { provider: p });
    return backToLobby(c, 'fehler');
  }

  const entry = await admission(c.db, c.now, p, identity, row.account_id);
  if (entry === 'vergeben') return backToLobby(c, 'vergeben');
  const session = await newSession(c.db, entry.accountId, c.now);
  try {
    await c.db.batch([...entry.stmts, session.stmt]);
  } catch (err) {
    // Two parallel first sign-ins of the same person: the second one loses the identity race. Try again = signed in.
    logFailure('account_signin_failed', err, { provider: p });
    return backToLobby(c, 'fehler');
  }
  logSignIn(p, entry.result);
  return backToLobby(c, entry.result, [cookie('pt_session', session.token, c.secure, SESSION_TTL_MS)]);
}
