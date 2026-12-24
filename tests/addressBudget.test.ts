/** What one address may do in a minute: a table with rules of its own is kept for weeks, a write costs the database. */
import { beforeEach, expect, it, vi } from 'vitest';
import { sqliteRoomStorage } from './support/sqlite';

type Hook = (r: Request, lobby: { className: string; name: string }) => Promise<Request | Response>;
vi.mock('cloudflare:workers', () => ({ DurableObject: class { constructor(public ctx: unknown) {} } }));
vi.mock('partyserver', () => ({
  Server: class {},
  getServerByName: vi.fn(),
  /** The real one asks the hook that fits and hands the request to the room. */
  routePartykitRequest: async (r: Request, _env: unknown, hooks: { onBeforeConnect: Hook; onBeforeRequest: Hook }) => {
    const lobby = { className: 'Main', name: new URL(r.url).pathname.split('/')[3]! };
    const passed = await (r.headers.get('Upgrade') ? hooks.onBeforeConnect : hooks.onBeforeRequest)(r, lobby);
    return passed instanceof Response ? passed : new Response('room', { status: 200 });
  },
}));
const [worker, directory] = ['../worker/index.ts', '../worker/matchDirectory.ts'];
const { default: site } = await import(worker!);
const { MatchDirectory } = await import(directory!);

const RULES = { sb: 25, bb: 50, stack: 5000, timer: 30, seats: 6 };
let env: { MatchDirectory: { idFromName: () => number; get: () => unknown } };
let codes = 0;
const code = () => `CLUB-T${String(codes++).padStart(4, '0')}`;
const ask = (ip: string, path: string, init: RequestInit = {}) =>
  site.fetch(new Request(`https://unit.invalid/parties/main/${path}`, { ...init, headers: { 'CF-Connecting-IP': ip, ...init.headers } }), env) as Promise<Response>;
const post = (ip: string) => ask(ip, code(), { method: 'POST', body: JSON.stringify(RULES) });
const socket = (ip: string, query = '') => ask(ip, code() + query, { headers: { Upgrade: 'websocket' } });

beforeEach(() => {
  const dir = new MatchDirectory({ storage: { ...sqliteRoomStorage(), setAlarm: vi.fn() }, waitUntil: vi.fn() }, {});
  env = { MatchDirectory: { idFromName: () => 1, get: () => dir } };
});

it('stops an address after thirty tables in a minute, whichever way they are opened', async () => {
  for (let i = 0; i < 15; i++) {
    expect((await post('192.0.2.1')).status).toBe(200);
    expect((await socket('192.0.2.1', '?sb=25&bb=50')).status).toBe(200);
  }
  const refused = await post('192.0.2.1');
  expect(refused.status).toBe(429);
  expect(Number(refused.headers.get('Retry-After'))).toBeGreaterThan(0);
  expect((await socket('192.0.2.1', '?sb=25&bb=50')).status).toBe(429);
  expect((await post('192.0.2.2')).status).toBe(200);
});

it('counts nobody who only looks at a table or comes back to one', async () => {
  for (let i = 0; i < 40; i++) {
    expect((await socket('192.0.2.1', '?pid=p&token=t')).status).toBe(200);
    expect((await ask('192.0.2.1', code())).status).toBe(200);
  }
  expect((await post('192.0.2.1')).status).toBe(200);
});

it('stops an address that writes without end to accounts, friends or parties', async () => {
  const send = (ip: string, path: string, init: RequestInit = {}) =>
    site.fetch(new Request(`https://unit.invalid${path}`, { ...init, headers: { 'CF-Connecting-IP': ip } }), env) as Promise<Response>;
  for (let i = 0; i < 40; i++) {
    expect((await send('192.0.2.1', '/api/account/me', { method: 'PATCH' })).status).not.toBe(429);
    expect((await send('192.0.2.1', '/api/social/friends/remove', { method: 'POST' })).status).not.toBe(429);
    expect((await send('192.0.2.1', '/api/account/oauth/google/start')).status).not.toBe(429);
  }
  expect((await send('192.0.2.1', '/api/account/me', { method: 'PATCH' })).status).toBe(429);
  expect((await send('192.0.2.1', '/api/social/live')).status).toBe(429);
  // Reading goes on, and so does everybody else.
  expect((await send('192.0.2.1', '/api/account/me')).status).not.toBe(429);
  expect((await send('192.0.2.2', '/api/account/me', { method: 'PATCH' })).status).not.toBe(429);
});

it('opens tables as before while the directory does not answer', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  env.MatchDirectory.get = () => ({ charge: async () => { throw new Error('down'); } });
  expect((await post('192.0.2.1')).status).toBe(200);
  expect(log).toHaveBeenCalled();
  log.mockRestore();
});
