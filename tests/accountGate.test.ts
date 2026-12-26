/** Who somebody is at a table comes from the session cookie, read by the worker, and from nowhere else. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ACCOUNT_HEADER } from '../party/http';
import { seasonAt } from '../shared/competitive/season';
import { signedInAccount } from './support/account';
import { sqliteD1, sqliteRoomStorage, type FakeD1 } from './support/sqlite';

type Hook = (r: Request, lobby: { className: string; name: string }) => Promise<Request | Response>;
let room: Request | null = null;
vi.mock('cloudflare:workers', () => ({ DurableObject: class { constructor(public ctx: unknown) {} } }));
vi.mock('partyserver', () => ({
  getServerByName: vi.fn(),
  Server: class {
    name = 'CASUAL-ABCDEFGH';
    constructor(public ctx: unknown, public env: unknown) {}
    getConnection() { return null; }
  },
  routePartykitRequest: async (r: Request, _env: unknown, hooks: { onBeforeConnect: Hook; onBeforeRequest: Hook }) => {
    const lobby = { className: 'Main', name: new URL(r.url).pathname.split('/')[3] };
    const passed = await (r.headers.get('Upgrade') ? hooks.onBeforeConnect : hooks.onBeforeRequest)(r, lobby);
    if (passed instanceof Response) return passed;
    room = passed;
    return new Response('room');
  },
}));
const file = '../worker/index.ts';
const { Main, default: site } = await import(file);

const SITE = 'https://unit.invalid';
let db: FakeD1;
let cookie: string;
const env = (extra: object = {}) => ({ LEDGER_DB: db, ACCOUNTS: 'on', ...extra });
const visit = (headers: Record<string, string>, e: object = env()) =>
  site.fetch(new Request(`${SITE}/parties/main/CASUAL-ABCDEFGH`, { headers: { Upgrade: 'websocket', Origin: SITE, ...headers } }), e) as Promise<Response>;

beforeEach(async () => {
  db = sqliteD1();
  room = null;
  cookie = await signedInAccount(db, 'acc_a');
});

describe('on the way to a table', () => {
  it('the worker names the account of the cookie and drops a name that came from outside', async () => {
    await visit({ Cookie: cookie });
    expect(room!.headers.get(ACCOUNT_HEADER)).toBe('acc_a');
    await visit({ [ACCOUNT_HEADER]: 'acc_a' });
    expect(room!.headers.get(ACCOUNT_HEADER)).toBeNull();
    await visit({ Cookie: '__Host-pt_session=stolen', [ACCOUNT_HEADER]: 'acc_a' });
    expect(room!.headers.get(ACCOUNT_HEADER)).toBeNull();
    await visit({ Cookie: cookie }, env({ ACCOUNTS: undefined }));
    expect(room!.headers.get(ACCOUNT_HEADER)).toBeNull();
  });

  it('lets people play while the database does not answer', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    db.down = true;
    expect((await visit({ Cookie: cookie })).status).toBe(200);
    expect(room!.headers.get(ACCOUNT_HEADER)).toBe('?');
    log.mockRestore();
  });

  it('the room knows the RP of the account that arrives', async () => {
    db.db.prepare("INSERT INTO account_seasons(account_id, season, rp, progress, version, updated_ms) VALUES ('acc_a', 'S1', 340, '{}', 1, 1)").run();
    const main = new Main({ storage: { ...sqliteRoomStorage(), kv: { get: () => undefined, put: () => {} } }, waitUntil: () => {} }, env());
    const connect = vi.fn();
    Object.assign(main, { poker: main.room });
    main.poker.table.connect = connect;
    await main.onConnect({ id: 'c1', send: vi.fn(), close: vi.fn() }, { request: new Request(`${SITE}/parties/main/CASUAL-ABCDEFGH`, { headers: { [ACCOUNT_HEADER]: 'acc_a' } }) });
    expect(connect).toHaveBeenCalledWith('c1', {}, { id: 'acc_a', rp: 340, leaves: [], keepsakes: ['rim_bronze', 'rim_silber'] });
    main.poker.table.dispose();
  });
});

describe('GET /api/challenges', () => {
  const ask = (headers: Record<string, string> = {}, e: object = env(), method = 'GET') => site.fetch(new Request(`${SITE}/api/challenges`, { headers, method }), e) as Promise<Response>;

  it('answers the signed-in account with its season', async () => {
    const res = await ask({ Cookie: cookie });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ rp: 0, season: {}, day: { count: 0 }, week: [{ count: 0 }, { count: 0 }, { count: 0 }] });
  });

  it('has nothing for guests, for a server without accounts, and nothing to write', async () => {
    expect((await ask()).status).toBe(401);
    expect((await ask({ Cookie: cookie }, env({ ACCOUNTS: undefined }))).status).toBe(404);
    expect((await ask({ Cookie: cookie }, env(), 'POST')).status).toBe(405);
  });
});

describe('POST /api/chips/refill', () => {
  const pay = (body: unknown, headers: Record<string, string> = {}, e: object = env()) =>
    site.fetch(new Request(`${SITE}/api/chips/refill`, { method: 'POST', body: JSON.stringify(body), headers: { Origin: SITE, 'Content-Type': 'application/json', Cookie: cookie, ...headers } }), e) as Promise<Response>;
  const order = { id: 'abcdefgh', tier: 'basalt', price: 10 };

  it('takes the RP of the signed-in account and answers with what is left', async () => {
    db.db.prepare("INSERT INTO account_seasons(account_id, season, rp, progress, version, updated_ms) VALUES ('acc_a', ?, 40, '{}', 1, 1)").run(seasonAt(Date.now()).id);
    for (let i = 0; i < 2; i++) {
      const res = await pay(order);
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ rp: 30, refillsToday: 1, booked: ['refill:abcdefgh'] });
    }
    expect((await pay({ ...order, id: 'abcdefg2' })).status).toBe(409);
  });

  it('refuses guests, foreign pages and orders that make no sense', async () => {
    expect((await pay(order, { Cookie: '' })).status).toBe(401);
    expect((await pay(order, { Origin: 'https://elsewhere.invalid' })).status).toBe(403);
    expect((await pay(order, {}, env({ ACCOUNTS: undefined }))).status).toBe(404);
    for (const bad of [{ ...order, id: 'x' }, { ...order, tier: 'gold' }, { ...order, price: '10' }, { ...order, price: 1.5 }, null, []]) expect((await pay(bad)).status).toBe(400);
    expect((await pay(order)).status).toBe(409);
  });
});

describe('POST /api/match/request', () => {
  it('holds a Competitive chair for an account only', async () => {
    const fetch = vi.fn(async () => new Response('held'));
    const e = env({ MatchDirectory: { idFromName: () => 1, get: () => ({ fetch }) } });
    const ask = (path: string, headers: Record<string, string> = {}, on: object = e) => site.fetch(new Request(`${SITE}/api/match/${path}`, { method: path === 'list' ? 'GET' : 'POST', headers }), on) as Promise<Response>;
    expect((await ask('request')).status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
    expect((await ask('request', { Cookie: cookie })).status).toBe(200);
    expect((await ask('list')).status).toBe(200);
    expect((await ask('watch')).status).toBe(200);
    expect((await ask('request', {}, { ...e, ACCOUNTS: undefined })).status).toBe(200);
  });
});
