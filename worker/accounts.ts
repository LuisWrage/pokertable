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
import { forgetDaily } from './dailyHand';
import { forgetEvenings } from './evenings';
import { forgetHands } from './handShelf';
import { logFailure } from './logFailure';
import { forgetPush } from './push';

type ProviderId = 'google' | 'discord';
const PROVIDERS: readonly ProviderId[] = ['google', 'discord'];

export interface AccountEnv {
  LEDGER_DB?: D1Like;
  /** "on" enables the routes; they need the global migrations 0008 to 0011. */
  ACCOUNTS?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  /**
   * LOCAL QA ONLY (wrangler.local.jsonc): base URL of a mock OAuth server (scripts/qa/oauth-mock.mjs) that
   * replaces both providers' endpoints. Never set it in wrangler.jsonc.
   */
  OAUTH_MOCK_BASE?: string;
}

const SESSION_TTL_MS = 180 * 24 * 3600 * 1000;
export const STATE_TTL_MS = 10 * 60 * 1000;
/** Upper bound of pending sign-ins in D1. Beyond it the oldest makes room, so a flood neither grows the table nor locks anybody out. */
export const MAX_OPEN_STATES = 2000;
/** A fresh account takes the guest's name only within this window after its creation. */
export const FRESH_ACCOUNT_MS = 15 * 60 * 1000;
const MAX_NAME = 16;
const MAX_BODY_BYTES = 16 * 1024;
const MAX_SNAPSHOT_BYTES = 4096;
const GUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;
const STATE_COOKIE = 'pt_oauth';

type Json = Record<string, unknown>;

interface AccountView {
  id: string;
  name: string;
  loadout: CosmeticLoadout;
  /** How far this player is with learning the game. */
  intro: IntroProgress;
  /** Providers this account can sign in with. */
  logins: ProviderId[];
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

/* ------------------------------------------------------------------ providers */

interface ProviderSpec {
  authorize: string;
  token: string;
  user: string;
  scope: string;
  pkce: boolean;
  /** Stable subject and a display name from the provider's user response. */
  identity(body: Json): { subject: string; name: string } | null;
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

function providerSpec(p: ProviderId, mockBase?: string): ProviderSpec {
  const m = mockBase?.replace(/\/$/, '');
  if (p === 'google') {
    return {
      authorize: m ? `${m}/google/authorize` : 'https://accounts.google.com/o/oauth2/v2/auth',
      token: m ? `${m}/google/token` : 'https://oauth2.googleapis.com/token',
      user: m ? `${m}/google/userinfo` : 'https://openidconnect.googleapis.com/v1/userinfo',
      scope: 'openid profile',
      pkce: true,
      identity: (b) => (typeof b.sub === 'string' && b.sub ? { subject: b.sub, name: text(b.given_name) || text(b.name) } : null),
    };
  }
  return {
    authorize: m ? `${m}/discord/authorize` : 'https://discord.com/oauth2/authorize',
    token: m ? `${m}/discord/token` : 'https://discord.com/api/oauth2/token',
    user: m ? `${m}/discord/users/@me` : 'https://discord.com/api/users/@me',
    scope: 'identify',
    pkce: false,
    identity: (b) => (typeof b.id === 'string' && b.id
      ? { subject: b.id, name: text(b.global_name) || text(b.username) }
      : null),
  };
}

function credentials(env: AccountEnv, p: ProviderId): { id: string; secret: string } | null {
  const id = p === 'google' ? env.GOOGLE_CLIENT_ID : env.DISCORD_CLIENT_ID;
  const secret = p === 'google' ? env.GOOGLE_CLIENT_SECRET : env.DISCORD_CLIENT_SECRET;
  return id && secret ? { id, secret } : null;
}

const configuredProviders = (env: AccountEnv) => PROVIDERS.filter(p => credentials(env, p));
const isProvider = (v: string): v is ProviderId => (PROVIDERS as readonly string[]).includes(v);

/* ------------------------------------------------------------------ small helpers */

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const randomId = (n = 16) => b64url(crypto.getRandomValues(new Uint8Array(n)));

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

function cleanName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  // Control characters out, whitespace collapsed (same rule as the lobby's cleanPlayerName).
  return raw.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
}

const fail = (code: string, status: number) => json({ error: code }, status);

function cookieName(secure: boolean, base = 'pt_session'): string {
  // __Host- needs Secure; plain http (wrangler dev on localhost) uses the bare name.
  return secure ? `__Host-${base}` : base;
}

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('Cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim() || null;
  }
  return null;
}

function cookie(base: string, value: string | null, secure: boolean, maxAgeMs: number): string {
  const attrs = `Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
  return value ? `${cookieName(secure, base)}=${value}; ${attrs}; Max-Age=${Math.floor(maxAgeMs / 1000)}`
    : `${cookieName(secure, base)}=; ${attrs}; Max-Age=0`;
}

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

interface Ctx { db: D1Like; now: number; secure: boolean; origin: string }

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
  const logins = (row.logins ?? '').split(',').filter(isProvider).sort();
  const intro = { hands: Math.min(INTRO_HANDS, row.hands ?? 0), understood: row.understood === 1 };
  return { id: row.id, name: row.name, loadout, intro, logins, createdMs: row.created };
}

/** The account behind the session cookie, or null. */
export async function sessionAccount(request: Request, secure: boolean, db: D1Like, now: number): Promise<{ id: string; hash: Uint8Array } | null> {
  const token = readCookie(request, cookieName(secure));
  if (!token || token.length > 64) return null;
  const hash = await sha256(token);
  const row = await db.prepare(`SELECT s.player_id AS id FROM sessions s JOIN accounts a ON a.player_id = s.player_id
    WHERE s.token_hash = ?1 AND s.revoked_ms IS NULL AND s.expires_ms > ?2`).bind(hash, now).first<{ id: string }>();
  return row ? { id: row.id, hash } : null;
}

async function newSession(db: D1Like, accountId: string, now: number): Promise<{ token: string; stmt: D1PreparedLike }> {
  const token = randomId(32);
  const stmt = db.prepare('INSERT INTO sessions(token_hash, player_id, issued_ms, expires_ms, revoked_ms) VALUES (?1, ?2, ?3, ?4, NULL)')
    .bind(await sha256(token), accountId, now, now + SESSION_TTL_MS);
  return { token, stmt };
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

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** Whoever else knows the account hears that it is gone, or that one of its sign-ins ended. */
export interface AccountEvents {
  deleted(accountId: string): Promise<void>;
  signedOut(accountId: string): Promise<void>;
}
const NOBODY_ELSE: AccountEvents = { deleted: async () => {}, signedOut: async () => {} };

export async function handleAccount(request: Request, env: AccountEnv, now = Date.now(), f: FetchLike = fetch,
  events: AccountEvents = NOBODY_ELSE): Promise<Response> {
  if (!accountsEnabled(env)) return fail('ACCOUNTS_OFF', 404);
  const url = new URL(request.url);
  const c: Ctx = { db: env.LEDGER_DB, now, secure: url.protocol === 'https:', origin: url.origin };
  const route = url.pathname.slice('/api/account/'.length);
  const method = request.method;
  try {
    const oauth = /^oauth\/([a-z]+)\/(start|callback)$/.exec(route);
    if (oauth) {
      if (method !== 'GET' || !isProvider(oauth[1])) return fail('NOT_FOUND', 404);
      return oauth[2] === 'start' ? await oauthStart(c, env, request, url, oauth[1]) : await oauthCallback(c, env, request, url, oauth[1], f);
    }
    if (method !== 'GET') {
      // CSRF: a writing request has to come from this site's own pages, as JSON.
      if (request.headers.get('Origin') !== url.origin) return fail('BAD_ORIGIN', 403);
      if (!(request.headers.get('Content-Type') ?? '').includes('application/json')) return fail('BAD_REQUEST', 415);
    }
    const body = method === 'GET' ? {} : await readBody(request);
    if (!body) return fail('BAD_REQUEST', 400);
    switch (`${method} ${route}`) {
      case 'GET me': return await me(c, env, request);
      case 'PATCH me': return await patchMe(c, request, body);
      case 'DELETE me': return await deleteMe(c, request, events);
      case 'POST guest': return await claimGuest(c, request, body);
      case 'POST logout': return await logout(c, request, events);
      default: return fail('NOT_FOUND', 404);
    }
  } catch (err) {
    logFailure('account_error', err, { route });
    return fail('SERVER_ERROR', 500);
  }
}

async function me(c: Ctx, env: AccountEnv, request: Request): Promise<Response> {
  const s = await sessionAccount(request, c.secure, c.db, c.now);
  return json({ account: s ? await accountView(c.db, s.id) : null, providers: configuredProviders(env) });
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

async function deleteMe(c: Ctx, request: Request, events: AccountEvents): Promise<Response> {
  const s = await sessionAccount(request, c.secure, c.db, c.now);
  if (!s) return fail('SIGNED_OUT', 401);
  const del = (sql: string) => c.db.prepare(sql).bind(s.id);
  await c.db.batch([
    del('DELETE FROM oauth_states WHERE account_id = ?1'),
    del('DELETE FROM sessions WHERE player_id = ?1'),
    del('DELETE FROM identities WHERE account_id = ?1'),
    del('DELETE FROM account_devices WHERE account_id = ?1'),
    del('DELETE FROM account_loadouts WHERE account_id = ?1'),
    del('DELETE FROM account_intro WHERE account_id = ?1'),
    del('DELETE FROM account_seasons WHERE account_id = ?1'),
    ...forgetFriends(c.db, s.id),
    ...forgetHands(c.db, s.id),
    ...forgetDaily(c.db, s.id),
    ...forgetEvenings(c.db, s.id),
    ...forgetPush(c.db, s.id),
    del('DELETE FROM accounts WHERE player_id = ?1'),
    del('DELETE FROM players WHERE id = ?1'),
  ]);
  console.log(JSON.stringify({ evt: 'account_deleted' }));
  await events.deleted(s.id);
  return json({ ok: true }, 200, { 'Set-Cookie': cookie('pt_session', null, c.secure, 0) });
}

async function logout(c: Ctx, request: Request, events: AccountEvents): Promise<Response> {
  const s = await sessionAccount(request, c.secure, c.db, c.now);
  if (s) {
    await c.db.prepare('UPDATE sessions SET revoked_ms = ?2 WHERE token_hash = ?1').bind(s.hash, c.now).run();
    await events.signedOut(s.id);
  }
  return json({ ok: true }, 200, { 'Set-Cookie': cookie('pt_session', null, c.secure, 0) });
}

/* ------------------------------------------------------------------ OAuth */

const callbackUrl = (c: Ctx, p: ProviderId) => `${c.origin}/api/account/oauth/${p}/callback`;

function backToLobby(c: Ctx, result: string, cookies: string[] = []): Response {
  const headers = new Headers({ Location: `${c.origin}/?konto=${encodeURIComponent(result)}`, 'Cache-Control': 'no-store' });
  for (const ck of [...cookies, cookie(STATE_COOKIE, null, c.secure, 0)]) headers.append('Set-Cookie', ck);
  return new Response(null, { status: 302, headers });
}

async function pkceChallenge(verifier: string): Promise<string> {
  return b64url(await sha256(verifier));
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
  const state = randomId();
  const verifier = randomId(32);
  await c.db.prepare('INSERT INTO oauth_states(id, provider, verifier, account_id, created_ms, expires_ms) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(state, p, verifier, accountId, c.now, c.now + STATE_TTL_MS).run();
  const spec = providerSpec(p, env.OAUTH_MOCK_BASE);
  const target = new URL(spec.authorize);
  target.searchParams.set('response_type', 'code');
  target.searchParams.set('client_id', cred.id);
  target.searchParams.set('redirect_uri', callbackUrl(c, p));
  target.searchParams.set('scope', spec.scope);
  target.searchParams.set('state', state);
  target.searchParams.set('prompt', p === 'google' ? 'select_account' : 'none');
  if (spec.pkce) {
    target.searchParams.set('code_challenge', await pkceChallenge(verifier));
    target.searchParams.set('code_challenge_method', 'S256');
  }
  return new Response(null, {
    status: 302,
    headers: { Location: target.toString(), 'Cache-Control': 'no-store', 'Set-Cookie': cookie(STATE_COOKIE, state, c.secure, STATE_TTL_MS) },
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
  const spec = providerSpec(p, env.OAUTH_MOCK_BASE);
  let identity: { subject: string; name: string };
  try {
    identity = await fetchIdentity(f, spec, cred, code, callbackUrl(c, p), row.verifier);
  } catch (err) {
    logFailure('account_provider_failed', err, { provider: p });
    return backToLobby(c, 'fehler');
  }

  const known = await c.db.prepare('SELECT account_id FROM identities WHERE provider = ?1 AND subject_key = ?2')
    .bind(p, identity.subject).first<{ account_id: string }>();
  let accountId: string;
  const stmts: D1PreparedLike[] = [];
  if (row.account_id) {
    // Connect this provider to the signed-in account (started with ?link=1).
    if (known && known.account_id !== row.account_id) return backToLobby(c, 'vergeben');
    accountId = row.account_id;
    if (!known) {
      stmts.push(c.db.prepare('INSERT INTO identities(provider, subject_key, account_id, verified_ms) VALUES (?1, ?2, ?3, ?4)')
        .bind(p, identity.subject, accountId, c.now));
    }
  } else if (known) {
    accountId = known.account_id;
    stmts.push(c.db.prepare('UPDATE identities SET verified_ms = ?3 WHERE provider = ?1 AND subject_key = ?2').bind(p, identity.subject, c.now));
  } else {
    accountId = `acc_${randomId()}`;
    const name = cleanName(identity.name) || 'Spieler';
    stmts.push(
      c.db.prepare(`INSERT INTO players(id, kind, guest_id, display_name, name_key, created_ms, archived_ms)
        VALUES (?1, 'human', NULL, ?2, ?3, ?4, NULL)`).bind(accountId, name, `acct:${accountId}`, c.now),
      c.db.prepare(`INSERT INTO accounts(player_id, kind, linked_ms) VALUES (?1, 'human', ?2)`).bind(accountId, c.now),
      c.db.prepare('INSERT INTO identities(provider, subject_key, account_id, verified_ms) VALUES (?1, ?2, ?3, ?4)')
        .bind(p, identity.subject, accountId, c.now),
      c.db.prepare(`INSERT INTO account_loadouts(account_id, loadout, updated_ms) VALUES (?1, '{}', ?2)`).bind(accountId, c.now),
    );
  }
  const session = await newSession(c.db, accountId, c.now);
  try {
    await c.db.batch([...stmts, session.stmt]);
  } catch (err) {
    // Two parallel first sign-ins of the same person: the second one loses the identity race. Try again = signed in.
    logFailure('account_signin_failed', err, { provider: p });
    return backToLobby(c, 'fehler');
  }
  console.log(JSON.stringify({ evt: 'account_signin', provider: p, kind: row.account_id ? 'link' : known ? 'login' : 'new' }));
  const result = row.account_id ? 'verbunden' : known ? 'angemeldet' : 'neu';
  return backToLobby(c, result, [cookie('pt_session', session.token, c.secure, SESSION_TTL_MS)]);
}

/** Swaps the code for the player's identity. Throws with the step that failed; the message never holds a token. */
async function fetchIdentity(f: FetchLike, spec: ProviderSpec, cred: { id: string; secret: string }, code: string,
  redirectUri: string, verifier: string): Promise<{ subject: string; name: string }> {
  const form = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: cred.id, client_secret: cred.secret });
  if (spec.pkce) form.set('code_verifier', verifier);
  const tokenRes = await f(spec.token, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: form.toString(),
  });
  if (!tokenRes.ok) throw new Error(`token endpoint answered ${tokenRes.status}`);
  const token: Json = await tokenRes.json();
  if (typeof token.access_token !== 'string') throw new Error('no access token in the answer');
  const userRes = await f(spec.user, { headers: { Authorization: `Bearer ${token.access_token}`, Accept: 'application/json' } });
  if (!userRes.ok) throw new Error(`user endpoint answered ${userRes.status}`);
  const user: Json = await userRes.json();
  const id = spec.identity(user);
  if (!id || id.subject.length > 255) throw new Error('no usable identity in the answer');
  return id;
}
