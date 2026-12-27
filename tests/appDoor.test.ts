import { beforeEach, expect, it, vi } from 'vitest';
import { MatchRateLimit } from '../party/matchmaking/rateLimit';
import { signedInAccount } from './support/account';
import { APPLE_ENV } from './support/apple';
import { reached, SITE, site, type Site } from './support/site';
import { sqliteD1, sqliteRoomStorage, type FakeD1 } from './support/sqlite';

vi.mock('cloudflare:workers', () => ({ DurableObject: class {} }));
vi.mock('partyserver', async () => (await import('./support/site')).partyserver());
const file = '../worker/index.ts';
const { default: worker } = await import(file);
const APP = 'capacitor://localhost';
const JSON_BODY = { 'Content-Type': 'application/json' };
const SOCKET = { Upgrade: 'websocket' };

let db: FakeD1;
let on: Site;
let cookie: string;
let bearer: { Authorization: string };
beforeEach(async () => {
  db = sqliteD1();
  on = site(db);
  cookie = await signedInAccount(db, 'ana');
  bearer = { Authorization: `Bearer ${cookie.split('=')[1]}` };
  reached.length = 0;
});
const ask = (path: string, headers: Record<string, string> = {}, method = 'GET', body?: object): Promise<Response> =>
  worker.fetch(new Request(SITE + path, { method, headers: { Origin: APP, ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) }), on.env, { waitUntil: () => {} });
const ticket = async () => (await (await ask('/api/account/app/ticket', { ...bearer, ...JSON_BODY }, 'POST', {})).json()).ticket as string;

const OPEN = ['/api/match/list', '/api/account/me', '/api/account/app/ticket', '/api/challenges', '/api/chips/refill', '/api/hands/week', '/api/evenings', '/api/evenings/ABC', '/api/push/app', '/api/social/state', '/api/players/profile', '/parties/main/CLUB-AB234'];
const SHUT = ['/', '/room/CLUB-AB234', '/api/push', '/api/account/oauth/google/start', '/ops/outbox/X', '/parties/match-directory/global', '/api/challenges/x', '/api/evenings2', '/api/accounts'];

it.each(OPEN)('lets the app ask before %s, without counting it', async (path) => {
  const answer = await ask(path, { 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization, content-type' }, 'OPTIONS');
  expect(answer.status).toBe(204);
  expect(Object.fromEntries(answer.headers)).toMatchObject({
    'access-control-allow-origin': APP, vary: 'Origin', 'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE', 'access-control-allow-headers': 'Authorization, Content-Type',
  });
  expect(answer.headers.has('Access-Control-Allow-Credentials')).toBe(false);
  expect(on.charged).toEqual([]);
});

it.each(SHUT)('has no door at %s', async (path) => {
  for (const method of ['OPTIONS', 'GET']) expect((await ask(path, bearer, method)).headers.has('Access-Control-Allow-Origin')).toBe(false);
});

it('knows the app by its bearer, never by a cookie', async () => {
  const me = async (headers: Record<string, string>) => {
    const answer = await ask('/api/account/me', headers);
    expect([answer.headers.get('Access-Control-Allow-Origin'), answer.headers.get('Access-Control-Expose-Headers'), answer.headers.get('Set-Cookie')]).toEqual([APP, 'Retry-After', null]);
    return (await answer.json()).account?.name ?? null;
  };
  expect(await me(bearer)).toBe('ana');
  expect(await me({ Cookie: cookie })).toBeNull();
  for (const Authorization of ['Bearer x', `Bearer x; ${cookie}`, `Basic ${cookie.split('=')[1]}`]) expect(await me({ Cookie: cookie, Authorization })).toBeNull();
  const patch = (headers: Record<string, string>) => ask('/api/account/me', { ...headers, ...JSON_BODY }, 'PATCH', { name: 'Neu' });
  expect((await patch({ Cookie: cookie })).status).toBe(401);
  expect((await patch(bearer)).status).toBe(200);
  expect((await ask('/api/social/party/leave', { ...bearer, ...JSON_BODY }, 'POST', {})).status).toBe(200);
  expect(on.hub[0].headers.get('x-pokertable-account')).toBe('ana');
  const out = await ask('/api/account/logout', { ...bearer, ...JSON_BODY }, 'POST', {});
  expect([out.status, out.headers.get('Set-Cookie')]).toEqual([200, null]);
  expect(await me(bearer)).toBeNull();
});

it('a refusal can be read by the app as well', async () => {
  const answer = await ask('/api/challenges');
  expect([answer.status, answer.headers.get('Access-Control-Allow-Origin')]).toEqual([401, APP]);
});

it('a socket is somebody by a ticket alone, once, and the room never sees it', async () => {
  const good = await ticket();
  const table = (query: string, headers = {}) => ask(`/parties/main/CLUB-AB234${query}`, { ...SOCKET, 'x-pokertable-account': 'ben', ...headers });
  expect((await table(`?pid=p1&_ticket=${good}`)).status).toBe(200);
  expect((await table('?pid=p1', { ...bearer, Cookie: cookie })).status).toBe(200);
  expect(reached.map((r) => r.headers.get('x-pokertable-account'))).toEqual(['ana', null]);
  for (const r of reached) {
    expect([r.headers.get('Cookie'), r.headers.get('Authorization'), r.headers.get('Origin')]).toEqual([null, null, SITE]);
    expect(new URL(r.url).searchParams.get('pid')).toBe('p1');
    expect(r.url).not.toContain('ticket');
  }
  for (const bad of [good, 'x', '']) expect((await table(`?_ticket=${bad}`)).status).toBe(401);
  const ended = await ticket();
  db.db.exec('UPDATE sessions SET revoked_ms = 5');
  expect((await table(`?_ticket=${ended}`)).status).toBe(401);
  expect(reached).toHaveLength(2);
});

it('the line of the friends opens with a ticket only', async () => {
  const live = (query = '', headers = {}) => ask(`/api/social/live${query}`, { ...SOCKET, ...headers });
  expect((await live(`?_ticket=${await ticket()}`)).status).toBe(200);
  expect(on.hub[0].headers.get('x-pokertable-account')).toBe('ana');
  expect(on.hub[0].url).not.toContain('ticket');
  expect((await live('', { ...bearer, Cookie: cookie })).status).toBe(401);
  expect((await live('?_ticket=x')).status).toBe(401);
});

it('a ticket on a page of the site means nothing and goes no further', async () => {
  const good = await ticket();
  await ask(`/parties/main/CLUB-AB234?_ticket=${good}`, { ...SOCKET, Origin: SITE });
  expect(reached[0].headers.get('x-pokertable-account')).toBeNull();
  expect(reached[0].url).not.toContain('ticket');
});

it('tickets have a budget of their own, enough for a round of friends behind one bad line', async () => {
  await ticket();
  await ask('/api/account/me', { ...bearer, ...JSON_BODY }, 'PATCH', { name: 'Neu' });
  await ask('/api/push/app', JSON_BODY, 'PUT', {});
  await ask('/api/push/app');
  expect(on.charged).toEqual(['tickets', 'writes', 'writes']);
  // Nine phones that try the table every four seconds and the friends at growing distances.
  const budget = new MatchRateLimit(sqliteRoomStorage().sql);
  for (let i = 0; i < 9 * (15 + 6); i++) expect(budget.chargeFor('tickets', 'pub', i)).toBe(0);
  expect(budget.chargeFor('writes', 'pub', 1000)).toBe(0);
});

it('tells iPhones which links belong to the app, once it has an owner', async () => {
  const path = '/.well-known/apple-app-site-association';
  expect((await ask(path)).status).toBe(404);
  Object.assign(on.env, APPLE_ENV);
  const answer = await ask(path);
  expect(answer.headers.get('Content-Type')).toBe('application/json');
  expect(await answer.json()).toEqual({ applinks: { details: [{ appIDs: ['TEAM123456.app.pokerclub.test'], components: [{ '/': '/room/*' }, { '/': '/hand/*' }, { '/': '/abend/*' }] }] } });
});
