/** What the website asks of everybody who is not one of its own pages. The door of the iOS app must not loosen any of it. */
import { beforeEach, expect, it, vi } from 'vitest';
import { signedInAccount } from './support/account';
import { reached, SITE, site, type Site } from './support/site';
import { sqliteD1, type FakeD1 } from './support/sqlite';

vi.mock('cloudflare:workers', () => ({ DurableObject: class {} }));
vi.mock('partyserver', async () => (await import('./support/site')).partyserver());
const file = '../worker/index.ts';
const { default: worker } = await import(file);
const CTX = { waitUntil: () => {} };
const STRANGERS = ['null', '*', 'https://evil.invalid', 'http://localhost', 'https://localhost', 'http://localhost:5173', 'ionic://localhost', 'capacitor://localhost.evil.invalid', 'capacitor://localhost:1', 'Capacitor://localhost', 'capacitor://localhost/'];
const SOCKET = { Upgrade: 'websocket' };
const JSON_BODY = { 'Content-Type': 'application/json' };

let db: FakeD1;
let on: Site;
let cookie: string;
beforeEach(async () => {
  db = sqliteD1();
  on = site(db);
  cookie = await signedInAccount(db, 'ana');
  reached.length = 0;
});
const ask = (path: string, headers: Record<string, string> = {}, method = 'GET', body?: object): Promise<Response> =>
  worker.fetch(new Request(SITE + path, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) }), on.env, CTX);

it.each(STRANGERS)('a page of %s writes nothing, opens nothing and may read no answer', async (origin) => {
  const from = { Origin: origin, Cookie: cookie, ...JSON_BODY };
  expect((await ask('/api/account/me', from, 'PATCH', { name: 'X' })).status).toBe(403);
  expect((await ask('/api/account/logout', from, 'POST', {})).status).toBe(403);
  expect((await ask('/api/social/party/leave', from, 'POST', {})).status).toBe(403);
  expect((await ask('/api/social/live', { ...from, ...SOCKET })).status).toBe(403);
  expect((await ask('/api/push', from, 'PUT', {})).status).toBe(403);
  expect((await ask('/api/chips/refill', from, 'POST', {})).status).toBe(403);
  expect((await ask('/api/evenings', from, 'POST', {})).status).toBe(403);
  expect((await ask('/parties/main/CLUB-AB234', { ...from, ...SOCKET })).status).toBe(403);
  const me = await ask('/api/account/me', from);
  const asked = await ask('/api/account/me', { ...from, 'Access-Control-Request-Method': 'PATCH' }, 'OPTIONS');
  for (const answer of [me, asked]) for (const name of ['Origin', 'Methods', 'Headers', 'Credentials']) expect(answer.headers.has(`Access-Control-Allow-${name}`)).toBe(false);
  expect(reached).toEqual([]);
  expect(on.hub).toEqual([]);
});

it('a page of the site is known by its cookie, a bearer or a ticket means nothing there', async () => {
  const token = cookie.split('=')[1];
  const name = async (headers: Record<string, string>) => (await (await ask('/api/account/me', headers)).json()).account?.name ?? null;
  expect(await name({ Cookie: cookie })).toBe('ana');
  for (const Origin of [SITE, ...STRANGERS]) expect(await name({ Origin, Authorization: `Bearer ${token}` })).toBeNull();
  expect(await name({ Authorization: `Bearer ${token}` })).toBeNull();
  expect((await ask('/api/challenges', { Authorization: `Bearer ${token}` })).status).toBe(401);
  await ask('/parties/main/CLUB-AB234', { ...SOCKET, Origin: SITE, Cookie: cookie, 'x-pokertable-account': 'ben' });
  await ask('/parties/main/CLUB-AB234', { ...SOCKET, Origin: SITE, Authorization: `Bearer ${token}`, 'x-pokertable-account': 'ana' });
  expect(reached.map((r) => r.headers.get('x-pokertable-account'))).toEqual(['ana', null]);
});
