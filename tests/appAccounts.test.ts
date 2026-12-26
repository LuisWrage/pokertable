import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleAccount, type AccountEnv } from '../worker/accounts';
import { redeemTicket } from '../worker/appTickets';
import type { FetchLike } from '../worker/providers';
import { MAX_OPEN_STATES, STATE_TTL_MS } from '../worker/sessions';
import { throughDoor, type AppCall } from '../worker/appDoor';
import { apple, APPLE_ENV, isOurs, readToken } from './support/apple';
import { rows, sqliteD1, type FakeD1 } from './support/sqlite';

const SITE = 'https://pokertable.test';
const APP = 'capacitor://localhost';
const T = Date.UTC(2026, 11, 26, 18);
const VERIFIER = 'v'.repeat(43);
const challengeOf = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');
const NEW_TABLES = ['app_sign_ins', 'app_codes', 'app_tickets', 'apple_grants', 'app_devices', 'apns_token'];

let db: FakeD1;
let env: AccountEnv;
let logs: string[];
beforeEach(() => {
  db = sqliteD1();
  env = { LEDGER_DB: db, ACCOUNTS: 'on', GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gs', DISCORD_CLIENT_ID: 'did', DISCORD_CLIENT_SECRET: 'ds' };
  logs = [];
  for (const way of ['log', 'error'] as const) vi.spyOn(console, way).mockImplementation((line) => void logs.push(String(line)));
});
afterEach(() => vi.restoreAllMocks());

/** Google and Discord: the code is the player's key there. */
const provider: FetchLike = async (url, init) => {
  if (url.endsWith('/token')) return Response.json({ access_token: new URLSearchParams(String(init?.body)).get('code') });
  const who = (init!.headers as Record<string, string>).Authorization.replace('Bearer ', '');
  return Response.json({ sub: who, id: who, name: who, username: who });
};
const count = (table: string) => rows<{ n: number }>(db.db, `SELECT count(*) n FROM ${table}`)[0].n;

/** The pages in the app: through the door, signed in by a bearer. */
async function app(method: string, path: string, body?: object, token?: string | null, { now = T, f = provider }: { now?: number; f?: FetchLike } = {}) {
  const sent = new Request(`${SITE}/api/account/${path}`, { method, headers: { Origin: APP, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const answer = await handleAccount((throughDoor(sent) as AppCall).request, env, now, f, undefined, true);
  return { status: answer.status, body: (await answer.json()) as Record<string, any> }; // oxlint-disable-line typescript/no-explicit-any
}

/** The browser the system lends the app, with its own cookies. */
function lent(jar = '') {
  let cookie = jar;
  return async (path: string, now = T) => {
    const answer = await handleAccount(new Request(SITE + path, { headers: { Cookie: cookie } }), env, now, provider);
    expect(answer.status).toBe(302);
    const set = answer.headers.getSetCookie();
    expect(set.some((c) => c.includes('pt_session'))).toBe(false);
    for (const c of set) if (c.startsWith('__Host-pt_oauth=')) cookie = c.split(';')[0];
    return new URL(answer.headers.get('Location')!);
  };
}

interface Try { p?: 'google' | 'discord'; who?: string; link?: string; verifier?: string; now?: number }
async function dialog({ p = 'google', who = 'ana', link, verifier = VERIFIER, now = T }: Try = {}) {
  const go = lent();
  const page = await go(`/api/account/oauth/${p}/start?app=1&challenge=${challengeOf(verifier)}${link === undefined ? '' : `&link=${link}`}`, now);
  if (page.protocol !== 'https:') return page;
  return await go(`/api/account/oauth/${p}/callback?state=${page.searchParams.get('state')}&code=${who}`, now);
}
async function signIn(how: Try = {}): Promise<string> {
  const back = await dialog(how);
  const { body } = await app('POST', 'app/token', { code: back.searchParams.get('code'), verifier: how.verifier ?? VERIFIER });
  return body.token as string;
}
const linkTicket = async (token: string) => (await app('POST', 'app/link', {}, token)).body.ticket as string;

describe('Google and Discord from the app', () => {
  it('ends in the app with a code, and the code with its verifier in a session', async () => {
    const back = await dialog();
    expect(`${back.protocol}//${back.host}`).toBe('pokerclub://konto');
    expect(back.searchParams.get('ergebnis')).toBe('neu');
    // Only the app itself makes the account.
    expect(count('accounts')).toBe(0);
    const code = back.searchParams.get('code')!;
    const { body } = await app('POST', 'app/token', { code, verifier: VERIFIER });
    expect(body.result).toBe('neu');
    expect((await app('GET', 'me', undefined, body.token)).body).toMatchObject({ account: { name: 'ana', logins: ['google'] }, providers: ['google', 'discord'] });
    expect((await dialog()).searchParams.get('ergebnis')).toBe('angemeldet');
    // Neither the code nor the session lies readable in the database or in the logs.
    const kept = JSON.stringify([...NEW_TABLES, 'sessions'].map((t) => rows(db.db, `SELECT * FROM ${t}`)));
    for (const secret of [code, body.token as string]) expect(kept + logs.join('')).not.toContain(secret);
  });

  it('a code works once, for the one who holds the verifier, for two minutes', async () => {
    const take = async (code: string | null, verifier = VERIFIER, now = T) => (await app('POST', 'app/token', { code, verifier }, null, { now })).status;
    const code = async () => (await dialog()).searchParams.get('code');
    const first = await code();
    expect([await take(first), await take(first)]).toEqual([200, 400]);
    const stolen = await code();
    expect([await take(stolen, 'x'.repeat(43)), await take(stolen)]).toEqual([400, 400]);
    expect(await take(await code(), VERIFIER, T + 120_000)).toBe(400);
    expect(await take('nope')).toBe(400);
    expect(count('sessions')).toBe(1);
  });

  it('the callback belongs to the browser it began in, works once and not for another provider', async () => {
    const start = `/api/account/oauth/google/start?app=1&challenge=${challengeOf(VERIFIER)}`;
    const go = lent();
    const state = (await go(start)).searchParams.get('state')!;
    const result = async (browser: ReturnType<typeof lent>, path: string, now = T) => (await browser(path, now)).searchParams.get('ergebnis');
    const callback = `/api/account/oauth/google/callback?state=${state}&code=ana`;
    expect(await result(lent(), callback)).toBe('fehler');
    expect(await result(go, callback)).toBe('neu');
    expect(await result(lent(`__Host-pt_oauth=${state}`), callback)).toBe('fehler');
    const next = async () => (await go(start)).searchParams.get('state')!;
    expect(await result(go, `/api/account/oauth/discord/callback?state=${await next()}&code=ana`)).toBe('fehler');
    expect(await result(go, `/api/account/oauth/google/callback?state=${await next()}&error=access_denied`)).toBe('abgebrochen');
    expect(await result(go, `/api/account/oauth/google/callback?state=${await next()}&code=ana`, T + STATE_TTL_MS)).toBe('fehler');
    expect(count('app_codes')).toBe(1);
    expect(await result(go, '/api/account/oauth/google/start?app=1')).toBe('fehler');
    env.DISCORD_CLIENT_ID = undefined;
    expect(await result(go, `/api/account/oauth/discord/start?app=1&challenge=${challengeOf(VERIFIER)}`)).toBe('aus');
  });

  it('a session cookie in the lent browser is neither used nor touched', async () => {
    const token = await signIn({ who: 'ben' });
    const go = lent(`__Host-pt_session=${token}`);
    const page = await go(`/api/account/oauth/discord/start?app=1&challenge=${challengeOf(VERIFIER)}`);
    const back = await go(`/api/account/oauth/discord/callback?state=${page.searchParams.get('state')}&code=new`);
    expect(back.searchParams.get('ergebnis')).toBe('neu');
  });

  it('unfinished sign-ins make room for new ones', async () => {
    const add = db.db.prepare("INSERT INTO app_sign_ins VALUES (?, 'google', 'v', 'c', NULL, ?)");
    db.db.exec('BEGIN');
    for (let i = 0; i < MAX_OPEN_STATES; i++) add.run(createHash('sha256').update(String(i)).digest(), T + 1000 + i);
    db.db.exec('COMMIT');
    await lent()(`/api/account/oauth/google/start?app=1&challenge=${challengeOf(VERIFIER)}`);
    expect(count('app_sign_ins')).toBe(MAX_OPEN_STATES);
  });
});

describe('one more way into the account', () => {
  it('adds a provider and stays in the session', async () => {
    const token = await signIn();
    const back = await dialog({ p: 'discord', who: 'ana-d', link: await linkTicket(token) });
    expect(back.searchParams.get('ergebnis')).toBe('verbunden');
    expect((await app('GET', 'me', undefined, token)).body.account.logins).toEqual(['google']);
    expect((await app('POST', 'app/token', { code: back.searchParams.get('code'), verifier: VERIFIER }, token)).body).toEqual({ token, result: 'verbunden' });
    expect((await app('GET', 'me', undefined, token)).body.account.logins).toEqual(['discord', 'google']);
    expect(count('sessions')).toBe(1);
  });

  it('a link ticket in strange hands opens nothing and adds nothing', async () => {
    const token = await signIn();
    const stranger = await signIn({ p: 'discord', who: 'ben' });
    for (const bearer of [undefined, stranger]) {
      const back = await dialog({ p: 'discord', who: 'ana-d', link: await linkTicket(token) });
      expect((await app('POST', 'app/token', { code: back.searchParams.get('code'), verifier: VERIFIER }, bearer)).body).toEqual({ token: null, result: 'abgemeldet' });
    }
    expect(rows(db.db, "SELECT 1 FROM identities WHERE subject_key = 'ana-d'")).toEqual([]);
    expect(count('sessions')).toBe(2);
  });

  it('Discord always asks when it is for the app, and never on the website', async () => {
    const asked = async (query: string) => (await lent()(`/api/account/oauth/discord/start${query}`)).searchParams.get('prompt');
    expect(await asked(`?app=1&challenge=${challengeOf(VERIFIER)}`)).toBe('consent');
    expect(await asked('')).toBe('none');
  });

  it('refuses a provider that opens another account, and a session that ended meanwhile', async () => {
    await signIn({ p: 'discord', who: 'ben' });
    const token = await signIn();
    expect(String(await dialog({ p: 'discord', who: 'ben', link: await linkTicket(token) }))).toBe('pokerclub://konto?ergebnis=vergeben');
    const back = await dialog({ p: 'discord', who: 'free', link: await linkTicket(token) });
    const ticket = await linkTicket(token);
    await app('POST', 'logout', {}, token);
    expect((await app('POST', 'app/token', { code: back.searchParams.get('code'), verifier: VERIFIER })).body).toEqual({ token: null, result: 'abgemeldet' });
    for (const link of [ticket, 'nonsense', '']) expect((await dialog({ link })).searchParams.get('ergebnis')).toBe('abgemeldet');
    expect(rows(db.db, "SELECT 1 FROM identities WHERE subject_key = 'free'")).toEqual([]);
  });
});

describe('tickets', () => {
  it('are good once, for a minute, for their purpose and as long as the session', async () => {
    const token = await signIn();
    const fresh = async () => (await app('POST', 'app/ticket', {}, token)).body.ticket as string;
    const { id } = (await app('GET', 'me', undefined, token)).body.account;
    const one = await fresh();
    expect(JSON.stringify(rows(db.db, 'SELECT * FROM app_tickets'))).not.toContain(one);
    expect(await redeemTicket(db, 'link', one, T)).toBeNull();
    expect((await redeemTicket(db, 'socket', one, T + 59_999))?.account).toBe(id);
    expect(await redeemTicket(db, 'socket', one, T)).toBeNull();
    expect(await redeemTicket(db, 'socket', await fresh(), T + 60_000)).toBeNull();
    const last = await fresh();
    await app('POST', 'logout', {}, token);
    expect(await redeemTicket(db, 'socket', last, T)).toBeNull();
    expect((await app('POST', 'app/ticket', {}, token)).status).toBe(401);
    expect((await app('POST', 'app/ticket', {})).status).toBe(401);
  });

  it('do not pile up', async () => {
    const token = await signIn();
    for (let i = 0; i < 20; i++) await app('POST', 'app/ticket', {}, token);
    const newest = (await app('POST', 'app/ticket', {}, token)).body.ticket as string;
    expect(count('app_tickets')).toBe(8);
    expect(await redeemTicket(db, 'socket', newest, T)).not.toBeNull();
  });
});

describe('Sign in with Apple', () => {
  const withApple = () => Object.assign(env, APPLE_ENV);

  it('makes an account, opens it again and keeps what Apple needs for its end', async () => {
    withApple();
    const at = apple(T);
    const first = await app('POST', 'app/apple', { ...at.yes('001.a'), name: '  Ana \u0007 ' }, null, { f: at.f });
    expect(first.body.result).toBe('neu');
    const secret = at.calls.find((c) => c.url.endsWith('/auth/token'))!.form.get('client_secret')!;
    expect(readToken(secret)).toEqual([{ alg: 'ES256', kid: 'SIGNINKEY1' }, { iss: 'TEAM123456', iat: T / 1000, exp: T / 1000 + 300, aud: 'https://appleid.apple.com', sub: 'app.pokerclub.test' }]);
    expect(await isOurs(secret, 'signIn')).toBe(true);
    expect((await app('GET', 'me', undefined, first.body.token)).body).toMatchObject({ account: { name: 'Ana', logins: ['apple'] }, providers: ['google', 'discord', 'apple'] });
    expect((await app('POST', 'app/apple', at.yes('001.a'), null, { f: at.f })).body.result).toBe('angemeldet');
    // The same name and mail do not make somebody the same player.
    expect((await app('POST', 'app/apple', { ...at.yes('002.b'), name: 'Ana' }, null, { f: at.f })).body.result).toBe('neu');
    expect(count('accounts')).toBe(2);
    expect(rows(db.db, 'SELECT subject, refresh_token FROM apple_grants')).toEqual([{ subject: '001.a', refresh_token: 'refresh-001.a' }, { subject: '002.b', refresh_token: 'refresh-002.b' }]);
  });

  it('takes no token that is forged, too old, for another app or of another try, and no strange code', async () => {
    withApple();
    const at = apple(T);
    const [head, claims] = at.identityToken('001.a').split('.');
    const none = Buffer.from(JSON.stringify({ alg: 'none', kid: 'K1' })).toString('base64url');
    const bad = [
      at.yes('001.a', { forged: true }), at.yes('001.a', { head: { kid: 'K9' } }), at.yes('001.a', { head: { alg: 'HS256' } }),
      at.yes('001.a', { claims: { iss: 'https://evil.invalid' } }), at.yes('001.a', { claims: { aud: 'other.app' } }), at.yes('001.a', { claims: { exp: T / 1000 } }),
      at.yes('001.a', { claims: { exp: undefined } }), at.yes('001.a', { nonce: 'other' }), at.yes('001.a', { claims: { nonce: 'nonce' } }), at.yes('001.a', { claims: { sub: '' } }),
      { ...at.yes('001.a'), identityToken: `${none}.${claims}.` }, { ...at.yes('001.a'), identityToken: `${head}.${claims}` }, { ...at.yes('001.a'), identityToken: 'x.y.z' },
      { ...at.yes('001.a'), authorizationCode: 'used' },
      { ...at.yes('002.b'), identityToken: at.identityToken('001.a') },
    ];
    for (const [i, sent] of bad.entries()) expect((await app('POST', 'app/apple', sent, null, { f: at.f })).status, String(i)).toBe(400);
    expect(count('players')).toBe(0);
    for (const sent of bad) for (const secret of [sent.identityToken, sent.authorizationCode]) expect(logs.join('')).not.toContain(secret);
  });

  it('is added to the account of the bearer', async () => {
    withApple();
    const at = apple(T);
    const token = await signIn();
    expect((await app('POST', 'app/apple', { ...at.yes('001.a'), link: true }, token, { f: at.f })).body).toEqual({ token, result: 'verbunden' });
    expect((await app('GET', 'me', undefined, token)).body.account.logins).toEqual(['apple', 'google']);
    const other = await signIn({ who: 'ben' });
    expect((await app('POST', 'app/apple', { ...at.yes('001.a'), link: true }, other, { f: at.f })).body).toEqual({ token: null, result: 'vergeben' });
    expect((await app('POST', 'app/apple', { ...at.yes('003.c'), link: true }, null, { f: at.f })).status).toBe(401);
  });

  it('is off as long as one of its keys is missing, and nothing for the website', async () => {
    const at = apple(T);
    for (const key of ['APPLE_TEAM_ID', 'APPLE_BUNDLE_ID', 'APPLE_KEY_ID', 'APPLE_PRIVATE_KEY'] as const) {
      Object.assign(env, APPLE_ENV, { [key]: undefined });
      expect((await app('POST', 'app/apple', at.yes('001.a'), null, { f: at.f })).status).toBe(404);
      expect((await app('GET', 'me')).body.providers).toEqual(['google', 'discord']);
    }
    withApple();
    const web = (path: string, method = 'GET') => handleAccount(new Request(`${SITE}/api/account/${path}`, { method, headers: { Origin: SITE, 'Content-Type': 'application/json' }, ...(method === 'POST' ? { body: '{}' } : {}) }), env, T);
    expect((await (await web('me')).json()).providers).toEqual(['google', 'discord']);
    for (const path of ['app/apple', 'app/ticket', 'app/link', 'app/token']) expect((await web(path, 'POST')).status).toBe(404);
  });

  it.each([200, 500])('hears that the account is deleted; a %d from Apple does not keep it', async (status) => {
    withApple();
    const at = apple(T);
    at.state.revoke = status;
    const { token } = (await app('POST', 'app/apple', at.yes('001.a'), null, { f: at.f })).body;
    db.db.exec("INSERT INTO app_devices SELECT 'phone', 0, 'a:' || player_id, token_hash, 1, 1, 1, 1 FROM sessions");
    await app('POST', 'app/ticket', {}, token);
    await dialog({ p: 'discord', who: 'x', link: await linkTicket(token) });
    expect((await app('DELETE', 'me', {}, token, { f: at.f })).status).toBe(200);
    expect(at.calls.filter((c) => c.url.endsWith('/auth/revoke')).map((c) => [c.form.get('token'), c.form.get('token_type_hint')])).toEqual([['refresh-001.a', 'refresh_token']]);
    for (const table of [...NEW_TABLES, 'players', 'accounts', 'identities', 'sessions']) expect(count(table), table).toBe(0);
    expect(logs.join('')).not.toContain('refresh-');
  });
});

it('the website signs in, out and away on a database that has not seen migration 0016', async () => {
  for (const table of NEW_TABLES) db.db.exec(`DROP TABLE ${table}`);
  const jar = new Map<string, string>();
  const web = async (path: string, method = 'GET') => {
    const answer = await handleAccount(new Request(SITE + path, { method, headers: { Cookie: [...jar].map((c) => c.join('=')).join('; '), Origin: SITE, 'Content-Type': 'application/json' }, ...(method === 'GET' ? {} : { body: '{}' }) }), env, T, provider);
    for (const line of answer.headers.getSetCookie()) jar.set(...(line.split(';')[0].split('=') as [string, string]));
    return answer;
  };
  const signIn = async () => {
    const page = new URL((await web('/api/account/oauth/google/start')).headers.get('Location')!);
    return (await web(`/api/account/oauth/google/callback?state=${page.searchParams.get('state')}&code=ana`)).headers.get('Location');
  };
  expect(await signIn()).toBe(`${SITE}/?konto=neu`);
  expect((await web('/api/account/logout', 'POST')).status).toBe(200);
  expect(await signIn()).toBe(`${SITE}/?konto=angemeldet`);
  expect((await web('/api/account/me', 'DELETE')).status).toBe(200);
  expect(count('players')).toBe(0);
  // The app itself gets a clear answer.
  expect(String(await dialog())).toBe('pokerclub://konto?ergebnis=fehler');
});
