/** Friends, parties and profiles from the outside: requests with a cookie, and what the open pages hear. */
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { ACCOUNT_HEADER } from '../party/http';
import type { Seated } from '../party/table/model';
import { SEASON_CAST } from '../shared/competitive/seasonField';
import { buildSeasonLeaderboard } from '../shared/competitive/seasonLeaderboard';
import { getRank } from '../shared/competitive/tiers';
import { SOCIAL_CLOSED, type Friend, type Presence, type SocialNote, type SocialPush, type SocialState } from '../shared/social/types';
import { playsAt } from '../shared/utils/tableCodes';
import { MAX_FRIENDS } from '../worker/friendBook';
import { signedInAccount } from './support/account';
import { rows, sqliteD1, type FakeD1 } from './support/sqlite';

/** One table as the hub sees it. */
class Room {
  chairs = new Map<string, Seated>();
  /** Accounts that sit here without being anybody's business in the test. */
  taken = new Set<string>();
  brought: string[] = [];
  sent: string[] = [];
  /** Simulated players who sit here, and those somebody comes to watch. */
  regulars = new Set<string>();
  hosts = async (name: string) => this.regulars.has(name);
  expectRegular = async (name: string) => void this.regulars.add(name);
  whoIs = async (id: string) => this.chairs.get(id) ?? null;
  seats = async (account: string) => this.taken.has(account) || [...this.chairs.values()].some((s) => s.kind === 'account' && s.accountId === account);
  bringAlong = async (names: string[]) => void this.brought.push(...names);
  sendAway = async (names: string[]) => void this.sent.push(...names);
}
const roomsByCode = new Map<string, Room>();
const room = (code: string) => {
  if (!roomsByCode.has(code)) roomsByCode.set(code, new Room());
  return roomsByCode.get(code)!;
};

vi.mock('cloudflare:workers', () => ({ DurableObject: class { constructor(public ctx: unknown, public env: unknown) {} } }));
vi.mock('partyserver', () => ({
  getServerByName: async (_ns: unknown, code: string) => room(code),
  Server: class {},
  routePartykitRequest: async () => null,
}));
const file = '../worker/index.ts';
const { SocialHub, default: site } = await import(file);

const SITE = 'https://unit.invalid';
const START = Date.UTC(2026, 11, 24, 20);
const [listed, other] = SEASON_CAST as [string, string];

/** A page as the hub sees it. */
class Socket {
  heard: SocialPush[] = [];
  open = true;
  /** When the page last answered. */
  pinged: Date | null = null;
  closedWith: number | null = null;
  get readyState() { return this.open ? 1 : 3; }
  private attached: unknown = null;
  send = (text: string) => void this.heard.push(JSON.parse(text) as SocialPush);
  close = (code?: number) => { this.open = false; this.closedWith = code ?? null; };
  serializeAttachment = (a: unknown) => { this.attached = structuredClone(a); };
  deserializeAttachment = () => this.attached;
  notes = (): SocialNote[] => this.heard.flatMap((m) => (m.type === 'note' ? [m.note] : []));
  state = (): SocialState => this.heard.flatMap((m) => (m.type === 'state' ? [m.state] : [])).at(-1)!;
}

let db: FakeD1;
let cookies: Record<string, string>;
let sockets: Array<{ ws: Socket; tag: string }>;
let alarmAt: number | null;
let kv: Map<string, unknown>;
/** Holder of a name, and where somebody is whom nobody holds. */
let held: Map<string, string>;
let around: Record<string, Presence>;
/** Work that goes on after an answer: the calls of friends who are away. */
let waited: Array<Promise<unknown>>;
let hub: InstanceType<typeof SocialHub>;
let env: Record<string, unknown>;
/** Seconds until the next look at a player. */
let lookWait = 0;
/** What chance decides: 0.1 is a yes. */
let luck: MockInstance<() => number>;

const directory = {
  charge: async () => lookWait,
  whereabouts: async (names: string[]) => names.map((n) => {
    const holder = held.get(n) ?? null;
    const presence = holder ? (holder.startsWith('PARTY-') ? 'online' : 'table') : around[n] ?? 'offline';
    return { holder, presence, plays: presence === 'table' ? (holder ? playsAt(holder) : 'open') : null };
  }),
  openRound: async (name: string, from: string | null) => {
    if ((held.get(name) ?? null) !== from) return null;
    held.set(name, 'CASUAL-NEWROUND');
    return 'CASUAL-NEWROUND';
  },
  holdForParty: async (party: string, name: string) => {
    if (held.has(name) || around[name] !== 'online') return false;
    held.set(name, party);
    return true;
  },
  handOver: async (name: string, from: string, to: string) => {
    if (held.get(name) !== from) return false;
    held.set(name, to);
    return true;
  },
  renewRegulars: async () => [],
  releaseRegulars: async (holder: string, names: string[]) => { for (const n of names) if (held.get(n) === holder) held.delete(n); },
};

/** The object sleeps and wakes up again: only what is stored is left. */
function wake(): void {
  hub = new SocialHub({
    waitUntil: (work: Promise<unknown>) => void waited.push(work),
    storage: {
      kv: { get: (k: string) => structuredClone(kv.get(k)), put: (k: string, v: unknown) => void kv.set(k, structuredClone(v)) },
      setAlarm: async (at: number) => { alarmAt = at; },
      getAlarm: async () => alarmAt,
      deleteAlarm: async () => { alarmAt = null; },
    },
    getWebSockets: (tag?: string) => sockets.filter((s) => !tag || s.tag === tag).map((s) => s.ws),
    acceptWebSocket: (ws: Socket, [tag]: [string]) => void sockets.push({ ws, tag }),
    setWebSocketAutoResponse: () => {},
    getWebSocketAutoResponseTimestamp: (ws: Socket) => ws.pinged,
  }, env);
}

const call = async (path: string, who: string | null, body?: object, headers: Record<string, string> = {}) => {
  const res = await site.fetch(new Request(`${SITE}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { ...(who ? { Cookie: cookies[who] } : {}), ...(body ? { Origin: SITE, 'Content-Type': 'application/json' } : {}), ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }), env) as Response;
  return { status: res.status, ...(await res.json()) as { error?: string; state?: SocialState; profile?: unknown } };
};
const post = (path: string, who: string, body: object = {}) => call(`/api/social/${path}`, who, body);
const state = async (who: string) => (await call('/api/social/state', who)).state!;
const friend = async (who: string, name: string): Promise<Friend> => (await state(who)).friends.find((f) => f.name === name)!;

/** Opens a page of this account. */
async function page(who: string): Promise<Socket> {
  await hub.open(who);
  return sockets.at(-1)!.ws;
}

/** Time passes until the next thing the hub has to do, `times` times. */
async function pass(times = 1): Promise<void> {
  for (let i = 0; i < times && alarmAt !== null; i++) {
    vi.setSystemTime(alarmAt);
    alarmAt = null;
    await hub.alarm();
  }
}

/** Time passes until somebody has answered. */
async function answered(ws: Socket): Promise<SocialNote> {
  const before = ws.notes().length;
  for (let i = 0; i < 40 && ws.notes().length === before; i++) await pass();
  return ws.notes()[before];
}

async function befriend(a: string, b: string): Promise<void> {
  room('CASUAL-ABCDEFGH').chairs.set(`seat-${b}`, { kind: 'account', accountId: b, name: b, here: { hands: 3, won: 1 } });
  room('CASUAL-ABCDEFGH').chairs.set(`seat-${a}`, { kind: 'account', accountId: a, name: a, here: { hands: 3, won: 1 } });
  await post('friends/request', a, { ref: { table: 'CASUAL-ABCDEFGH', player: `seat-${b}` } });
  await post('friends/request', b, { ref: { table: 'CASUAL-ABCDEFGH', player: `seat-${a}` } });
}

/** Somebody sits down there. */
const sit = (who: string, table: string) => void room(table.slice(0, 10)).taken.add(who);

async function befriendListed(who: string, name = listed): Promise<void> {
  await post('friends/request', who, { ref: { season: name } });
  db.db.prepare('UPDATE friends SET answer_ms = 1 WHERE answer_ms IS NOT NULL').run();
  expect((await friend(who, name)).name).toBe(name);
}

beforeEach(async () => {
  waited = [];
  vi.useFakeTimers({ now: START, toFake: ['Date'] });
  vi.stubGlobal('WebSocketRequestResponsePair', class {});
  vi.stubGlobal('WebSocket', { OPEN: 1 });
  vi.stubGlobal('WebSocketPair', class { 0 = {}; 1 = new Socket(); });
  // Node knows no answer with status 101.
  const { Response: Real } = globalThis;
  vi.stubGlobal('Response', class extends Real { constructor(b: BodyInit | null, i?: ResponseInit) { super(b, i?.status === 101 ? { status: 200 } : i); } });
  luck = vi.spyOn(Math, 'random').mockReturnValue(0.1);
  db = sqliteD1();
  sockets = [];
  alarmAt = null;
  kv = new Map();
  held = new Map();
  lookWait = 0;
  around = { [listed]: 'online', [other]: 'table' };
  roomsByCode.clear();
  env = { LEDGER_DB: db, ACCOUNTS: 'on' };
  env.MatchDirectory = { idFromName: () => 'global', get: () => directory };
  env.SocialHub = { idFromName: () => 'global', get: () => ({ fetch: (r: Request) => hub.fetch(r), forget: (id: string) => hub.forget(id), signedOut: (id: string) => hub.signedOut(id) }) };
  cookies = {};
  for (const id of ['ana', 'ben', 'cem']) cookies[id] = await signedInAccount(db, id);
  wake();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the way in', () => {
  it('needs an account, the pages of this site and JSON', async () => {
    expect(await call('/api/social/state', null)).toMatchObject({ status: 401, error: 'SIGNED_OUT' });
    expect(await call('/api/social/state', null, undefined, { [ACCOUNT_HEADER]: 'ana' })).toMatchObject({ status: 401 });
    expect(await call('/api/social/party/leave', 'ana', {}, { Origin: 'https://elsewhere.invalid' })).toMatchObject({ status: 403 });
    expect(await call('/api/social/party/leave', 'ana', {}, { 'Content-Type': 'text/plain' })).toMatchObject({ status: 415 });
    expect(await call('/api/social/live', 'ana')).toMatchObject({ status: 404 });
    expect(await call('/api/social/live', 'ana', undefined, { Upgrade: 'websocket', Origin: 'https://elsewhere.invalid' })).toMatchObject({ status: 403 });
    expect(await call('/api/social/friends/steal', 'ana', {})).toMatchObject({ status: 404 });
    env.ACCOUNTS = undefined;
    expect(await call('/api/social/state', 'ana')).toMatchObject({ status: 404, error: 'SOCIAL_OFF' });
    expect(await call('/api/players/profile?me=1', 'ana')).toMatchObject({ status: 404 });
  });

  it('says so when the database does not answer', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    db.down = true;
    expect(await call('/api/social/state', 'ana')).toMatchObject({ status: 503 });
  });
});

describe('friends', () => {
  it('see each other come and go', async () => {
    await befriend('ana', 'ben');
    expect((await friend('ana', 'ben')).presence).toBe('offline');
    const ana = await page('ana');
    const ben = await page('ben');
    expect(ana.state().friends).toMatchObject([{ name: 'ben', presence: 'online' }]);
    await hub.webSocketMessage(ben, JSON.stringify({ type: 'place', place: 'table' }));
    await pass();
    expect(ana.state().friends[0].presence).toBe('table');
    ben.close();
    await hub.webSocketClose(ben);
    await pass();
    expect(ana.state().friends[0].presence).toBe('offline');
  });

  it('hear about a request and about its answer', async () => {
    const [ana, ben] = [await page('ana'), await page('ben')];
    room('CLUB-ABCDE').chairs.set('seat-ben', { kind: 'account', accountId: 'ben', name: 'ben', here: { hands: 0, won: 0 } });
    const asked = await post('friends/request', 'ana', { ref: { table: 'CLUB-ABCDE', player: 'seat-ben' } });
    expect(asked.state).toMatchObject({ friends: [], asked: [{ name: 'ben' }] });
    const [request] = ben.state().requests;
    expect(request).toMatchObject({ name: 'ana' });
    await post('friends/answer', 'ben', { id: request.id, yes: true });
    expect(ana.notes()).toEqual([{ kind: 'friend-yes', name: 'ben' }]);
    expect(ana.state()).toMatchObject({ asked: [], friends: [{ name: 'ben', presence: 'online' }] });
    await post('friends/remove', 'ana', { id: ana.state().friends[0].id });
    expect(ben.state().friends).toEqual([]);
  });

  it('that are simulated answer while the page is open', async () => {
    const ana = await page('ana');
    await post('friends/request', 'ana', { ref: { season: listed } });
    expect(ana.state().asked).toMatchObject([{ name: listed }]);
    expect(await answered(ana)).toEqual({ kind: 'friend-yes', name: listed });
    expect(ana.state()).toMatchObject({ asked: [], friends: [{ name: listed, presence: 'online' }] });
  });

  it('cannot be made with somebody without an account or nobody', async () => {
    const table = room('CLUB-ABCDE');
    table.chairs.set('seat-guest', { kind: 'guest', name: 'Gast', here: { hands: 0, won: 0 } });
    for (const player of ['seat-guest', 'seat-none']) expect(await post('friends/request', 'ana', { ref: { table: 'CLUB-ABCDE', player } })).toMatchObject({ error: 'NOBODY' });
    for (const ref of ['me', null, { season: 'Niemand' }, { table: '../x', player: 'seat-guest' }, { table: 'CLUB-ABCDE' }]) expect(await post('friends/request', 'ana', { ref })).toMatchObject({ error: 'BAD_REQUEST' });
  });

  it('are not asked by the hundred', async () => {
    for (const name of SEASON_CAST.slice(0, 20)) expect((await post('friends/request', 'ana', { ref: { season: name } })).status).toBe(200);
    wake();
    expect(await post('friends/request', 'ana', { ref: { season: SEASON_CAST[20] } })).toMatchObject({ status: 429 });
    vi.setSystemTime(START + 3_600_001);
    const atOnce = await Promise.all(SEASON_CAST.slice(20, 50).map((name) => post('friends/request', 'ana', { ref: { season: name } })));
    expect(atOnce.filter((a) => a.status === 200)).toHaveLength(20);
    vi.setSystemTime(START + 2 * 3_600_002);
    expect((await post('friends/request', 'ana', { ref: { season: SEASON_CAST[20] } })).status).toBe(200);
  });

  it('are not more than fit on a list, also for the one who says yes', async () => {
    await befriend('ana', 'ben');
    await post('friends/remove', 'ana', { id: (await friend('ana', 'ben')).id });
    await post('friends/request', 'ana', { ref: { table: 'CASUAL-ABCDEFGH', player: 'seat-ben' } });
    const add = db.db.prepare("INSERT INTO friends(account_id, other_key, id, state, since_ms, sim_name) VALUES ('ben', ?, ?, 'friend', 1, ?)");
    for (let i = 0; i < MAX_FRIENDS; i++) add.run(`sim:${SEASON_CAST[i % SEASON_CAST.length]}${i}`, `f_${String(i).padStart(16, '0')}`, SEASON_CAST[i % SEASON_CAST.length]);
    const { id } = (await state('ben')).requests[0];
    expect(await post('friends/answer', 'ben', { id, yes: true })).toMatchObject({ error: 'FULL' });
    expect((await post('friends/answer', 'ben', { id, yes: false })).status).toBe(200);
  });

  it('are not more than fit when everybody who was asked says yes', async () => {
    room('CASUAL-ABCDEFGH').chairs.set('seat-ben', { kind: 'account', accountId: 'ben', name: 'ben', here: { hands: 3, won: 1 } });
    room('CASUAL-ABCDEFGH').chairs.set('seat-ana', { kind: 'account', accountId: 'ana', name: 'ana', here: { hands: 3, won: 1 } });
    const add = db.db.prepare("INSERT INTO friends(account_id, other_key, id, state, since_ms, sim_name) VALUES ('ana', ?, ?, ?, 1, ?)");
    for (let i = 0; i < MAX_FRIENDS; i++) add.run(`sim:${SEASON_CAST[i % SEASON_CAST.length]}${i}`, `f_${String(i).padStart(16, '0')}`, i < 5 ? 'sent' : 'friend', SEASON_CAST[i % SEASON_CAST.length]);
    expect(await post('friends/request', 'ana', { ref: { table: 'CASUAL-ABCDEFGH', player: 'seat-ben' } })).toMatchObject({ error: 'FULL' });
  });
});

describe('the live line', () => {
  it('stays quiet when somebody changes places all the time, and tells the last one', async () => {
    await befriend('ana', 'ben');
    const [ana, ben] = [await page('ana'), await page('ben')];
    vi.setSystemTime(START + 60_000);
    const before = ana.heard.length;
    const read = vi.spyOn(db, 'prepare');
    for (let i = 0; i < 41; i++) await hub.webSocketMessage(ben, JSON.stringify({ type: 'place', place: i % 2 ? 'lobby' : 'table' }));
    expect(read.mock.calls.filter(([sql]) => sql.includes('LEFT JOIN players')).length).toBeLessThan(5);
    expect(ana.heard.length - before).toBeLessThan(3);
    await pass(2);
    expect(ana.state().friends[0].presence).toBe('table');
  });

  it('looks after everybody even if somebody writes every second', async () => {
    await befriendListed('ana');
    const ana = await page('ana');
    await pass(2);
    expect(ana.state().friends[0].presence).toBe('online');
    around[listed] = 'table';
    for (let i = 0; i < 100; i++) {
      vi.setSystemTime(Date.now() + 1000);
      if (alarmAt !== null && alarmAt <= Date.now()) { alarmAt = null; await hub.alarm(); }
      await post('party/leave', 'cem');
    }
    expect(ana.state().friends[0].presence).toBe('table');
  });

  it('ends when somebody signs out or the device fell silent', async () => {
    const [ana, ben] = [await page('ana'), await page('ben')];
    const res = await site.fetch(new Request(`${SITE}/api/account/logout`, { method: 'POST', headers: { Cookie: cookies.ana, Origin: SITE, 'Content-Type': 'application/json' }, body: '{}' }), env) as Response;
    expect(res.status).toBe(200);
    expect([ana.open, ana.closedWith]).toEqual([false, SOCIAL_CLOSED.askAgain]);
    ben.pinged = new Date(START);
    vi.setSystemTime(START + 10 * 60_000);
    await hub.alarm();
    expect(ben.open).toBe(false);
  });

  it('makes room for a new page by closing the oldest one for good', async () => {
    const pages = [];
    for (let i = 0; i < 9; i++) pages.push(await page('ana'));
    expect(pages.map((p) => p.closedWith)).toEqual([SOCIAL_CLOSED.madeRoom, ...Array(8).fill(null)]);
  });
});

describe('a party', () => {
  it('goes only where its leader sits', async () => {
    await befriendListed('ana');
    const { id } = await friend('ana', listed);
    const ana = await page('ana');
    expect(await post('party/invite', 'ana', { id, table: 'CLUB-ABCDE' })).toMatchObject({ status: 409, error: 'NOT_THERE' });
    await post('party/invite', 'ana', { id });
    await answered(ana);
    expect(await post('party/go', 'ana', { table: 'CLUB-ABCDE' })).toMatchObject({ status: 409, error: 'NOT_THERE' });
    expect(room('CLUB-ABCDE').brought).toEqual([]);
  });

  it('is one party, however many friends are invited at the same moment', async () => {
    await befriend('ana', 'ben');
    await befriendListed('ana');
    await page('ben');
    await Promise.all([post('party/invite', 'ana', { id: (await friend('ana', 'ben')).id }), post('party/invite', 'ana', { id: (await friend('ana', listed)).id })]);
    expect((await state('ana')).party!.members).toHaveLength(3);
    expect(held.get(listed)).toBe((kv.get('parties') as Array<{ id: string }>)[0].id);
  });

  it('does not ring somebody by the hundred', async () => {
    await befriend('ana', 'ben');
    await page('ben');
    const { id } = await friend('ana', 'ben');
    const statuses = [];
    for (let i = 0; i < 61; i++) {
      statuses.push((await post('party/invite', 'ana', { id })).status);
      await post('party/leave', 'ana');
    }
    expect([statuses.indexOf(429), new Set(statuses.slice(0, 60))]).toEqual([60, new Set([200])]);
  });

  it('of people starts with an invitation and follows its leader to the table', async () => {
    await befriend('ana', 'ben');
    const [ana, ben] = [await page('ana'), await page('ben')];
    await post('party/invite', 'ana', { id: (await friend('ana', 'ben')).id });
    expect(ana.state()).toMatchObject({ party: { leads: true, members: [{ you: true }, { name: 'ben', asked: true }] }, friends: [{ inParty: true }] });
    expect(ben.state()).toMatchObject({ party: null, invites: [{ from: 'ana', table: null }] });
    wake();
    await post('party/answer', 'ben', { id: ben.state().invites[0].id, yes: true });
    expect(ana.notes()).toEqual([{ kind: 'party-yes', name: 'ben' }]);
    sit('ben', 'CLUB-ABCDE');
    expect(await post('party/go', 'ben', { table: 'CLUB-ABCDE' })).toMatchObject({ error: 'NOT_LEADER' });
    sit('ana', 'CLUB-ABCDE');
    await post('party/go', 'ana', { table: 'CLUB-ABCDE-K7P2QX' });
    expect(ben.notes()).toEqual([{ kind: 'party-table', name: 'ana', table: 'CLUB-ABCDE-K7P2QX' }]);
    expect(ben.state().party).toMatchObject({ leads: false, table: 'CLUB-ABCDE-K7P2QX' });
    await post('party/leave', 'ben');
    expect(ana.state().party).toBeNull();
  });

  it('can be a duel, until somebody else is asked as well', async () => {
    await befriend('ana', 'ben');
    await befriendListed('ana');
    const [ana, ben] = [await page('ana'), await page('ben')];
    await post('party/invite', 'ana', { id: (await friend('ana', 'ben')).id, duel: true });
    expect([ana.state().party!.duel, ben.state().invites[0].duel]).toEqual([true, true]);
    await post('party/invite', 'ana', { id: (await friend('ana', listed)).id });
    expect([ana.state().party!.duel, ben.state().invites[0].duel]).toEqual([false, false]);
  });

  it('takes nobody out of a round', async () => {
    await befriend('ana', 'ben');
    await befriendListed('ana', other);
    const { id } = await friend('ana', 'ben');
    around[other] = 'table';
    const ben = await page('ben');
    await hub.webSocketMessage(ben, JSON.stringify({ type: 'place', place: 'table' }));
    expect(await post('party/invite', 'ana', { id })).toMatchObject({ error: 'AWAY' });
    expect(await post('party/invite', 'ana', { id: (await friend('ana', other)).id })).toMatchObject({ error: 'AWAY' });
    expect(await post('party/invite', 'cem', { id })).toMatchObject({ error: 'GONE' });
    expect((await state('ana')).party).toBeNull();
  });

  it('calls friends who are away, and nobody can tell who of them could be reached', async () => {
    await befriend('ana', 'ben');
    await befriendListed('ana', other);
    around[other] = 'offline';
    const called = [];
    for (const name of ['ben', other]) {
      await post('party/invite', 'ana', { id: (await friend('ana', name)).id });
      expect((await state('ana')).party).toMatchObject({ members: [{ you: true }, { name, asked: true }] });
      const from = Date.now();
      // Nobody answers: the page of the one who asked is open, the friend stays away.
      const ana = await page('ana');
      const note = await answered(ana);
      called.push([note.kind, Math.round((Date.now() - from) / 60_000), (await state('ana')).party]);
    }
    expect(called).toEqual([['party-no', 10, null], ['party-no', 10, null]]);
    expect(waited).toHaveLength(1);
    expect(held.size).toBe(0);
  });

  it('goes to tables where friends may sit together only', async () => {
    for (const table of ['COMP-BASALT-MR234567', 'INTRO-ABCDEFGH', 'CLUB-ABCDE/../x', 7]) expect(await post('party/go', 'ana', { table })).toMatchObject({ error: 'BAD_REQUEST' });
  });

  it('has the simulated friend to itself from the invitation on and brings them to the table', async () => {
    await befriendListed('ana');
    const ana = await page('ana');
    await post('party/invite', 'ana', { id: (await friend('ana', listed)).id });
    expect(held.get(listed)).toMatch(/^PARTY-/);
    expect(await answered(ana)).toEqual({ kind: 'party-yes', name: listed });
    sit('ana', 'CLUB-ABCDE');
    await post('party/go', 'ana', { table: 'CLUB-ABCDE' });
    expect(held.get(listed)).toBe('CLUB-ABCDE');
    expect(room('CLUB-ABCDE').brought).toEqual([listed]);
    expect(ana.state().friends[0].presence).toBe('table');
    sit('ana', 'CLUB-FGHJK');
    await post('party/go', 'ana', { table: 'CLUB-FGHJK' });
    expect([room('CLUB-ABCDE').sent, room('CLUB-FGHJK').brought]).toEqual([[listed], [listed]]);
    // They got up on their own.
    held.delete(listed);
    expect(await answered(ana)).toEqual({ kind: 'party-left', name: listed });
    expect(ana.state().party).toBeNull();
  });

  it('gets a no as well: the friend is free again and has no time for a while', async () => {
    await befriendListed('ana');
    const { id } = await friend('ana', listed);
    const ana = await page('ana');
    luck.mockReturnValue(0.7);
    await post('party/invite', 'ana', { id });
    expect(await answered(ana)).toEqual({ kind: 'party-no', name: listed });
    expect(held.size).toBe(0);
    expect(ana.state()).toMatchObject({ party: null, friends: [{ busy: true }] });
    wake();
    expect(await post('party/invite', 'ana', { id })).toMatchObject({ error: 'BUSY' });
    vi.setSystemTime(Date.now() + 11 * 60_000);
    expect((await post('party/invite', 'ana', { id })).status).toBe(200);
  });

  it('can be started from a running table: whoever says yes comes there', async () => {
    await befriendListed('ana');
    const ana = await page('ana');
    sit('ana', 'CLUB-ABCDE');
    await post('party/invite', 'ana', { id: (await friend('ana', listed)).id, table: 'CLUB-ABCDE-K7P2QX' });
    expect(room('CLUB-ABCDE').brought).toEqual([]);
    await answered(ana);
    expect(room('CLUB-ABCDE').brought).toEqual([listed]);
  });

  it('lets go of the simulated friends when it ends in the lobby', async () => {
    await befriendListed('ana');
    const ana = await page('ana');
    await post('party/invite', 'ana', { id: (await friend('ana', listed)).id });
    await answered(ana);
    await post('party/leave', 'ana');
    expect(held.size).toBe(0);
  });
});

describe('looking on at the table of a friend', () => {
  const goesTo = (ws: Socket, table?: string) => hub.webSocketMessage(ws, JSON.stringify({ type: 'place', place: 'table', table }));

  it('is offered while they sit at a table and leads there', async () => {
    await befriend('ana', 'ben');
    const [ana, ben] = [await page('ana'), await page('ben')];
    const { id } = await friend('ana', 'ben');
    expect(await post('friends/watch', 'ana', { id })).toMatchObject({ error: 'NOT_PLAYING' });
    await goesTo(ben);
    expect(await friend('ana', 'ben')).toMatchObject({ presence: 'table', plays: null });
    sit('ben', 'CLUB-ABCDE');
    await goesTo(ben, 'CLUB-ABCDE');
    await pass();
    expect(ana.state().friends[0]).toMatchObject({ presence: 'table', plays: 'open' });
    // The list says that they play, never where: the code comes only with the tap.
    expect(JSON.stringify(ana.heard)).not.toContain('CLUB-ABCDE');
    expect(await post('friends/watch', 'ana', { id })).toMatchObject({ status: 200, table: 'CLUB-ABCDE' });
  });

  it('is for friends only', async () => {
    await befriend('ana', 'ben');
    const ben = await page('ben');
    sit('ben', 'CLUB-ABCDE');
    await goesTo(ben, 'CLUB-ABCDE');
    const { id } = await friend('ana', 'ben');
    expect(await post('friends/watch', 'cem', { id })).toMatchObject({ error: 'GONE' });
    await post('friends/remove', 'ben', { id: (await friend('ben', 'ana')).id });
    expect(await post('friends/watch', 'ana', { id })).toMatchObject({ error: 'GONE' });
  });

  it('believes the table, not the page that names it', async () => {
    await befriend('ana', 'ben');
    const ben = await page('ben');
    await goesTo(ben, 'CLUB-ABCDE');
    const { id } = await friend('ana', 'ben');
    expect(await post('friends/watch', 'ana', { id })).toMatchObject({ error: 'NOT_PLAYING' });
    await goesTo(ben, '../x');
    expect((await friend('ana', 'ben')).plays).toBeNull();
  });

  it('leads to a Competitive table too, but not to the round in which somebody learns the game', async () => {
    await befriend('ana', 'ben');
    const ben = await page('ben');
    const { id } = await friend('ana', 'ben');
    for (const [table, plays] of [['COMP-BASALT-MR234567', 'ranked'], ['INTRO-ABCDEFGH', null]] as const) {
      room(table).taken.add('ben');
      await goesTo(ben, table);
      expect(await friend('ana', 'ben')).toMatchObject({ presence: 'table', plays });
      expect(await post('friends/watch', 'ana', { id })).toMatchObject(plays ? { table } : { error: 'NOT_PLAYING' });
    }
  });

  it('finds a simulated friend at a Competitive table', async () => {
    await befriendListed('ana', other);
    around[other] = 'table';
    held.set(other, 'COMP-BASALT-MP234567');
    room('COMP-BASALT-MP234567').regulars.add(other);
    const { id, plays } = await friend('ana', other);
    expect(plays).toBe('ranked');
    expect(await post('friends/watch', 'ana', { id })).toMatchObject({ table: 'COMP-BASALT-MP234567' });
  });

  it('finds a simulated friend in their round, or in a new one when they sit in none', async () => {
    await befriendListed('ana', other);
    around[other] = 'table';
    const { id, plays } = await friend('ana', other);
    expect(plays).toBe('open');
    expect(await post('friends/watch', 'ana', { id })).toMatchObject({ table: 'CASUAL-NEWROUND' });
    expect(room('CASUAL-NEWROUND').regulars).toEqual(new Set([other]));
    // Held in reserve by a room without a chair there: they come to a new round as well.
    held.set(other, 'CASUAL-ABCDEFGH');
    expect(await post('friends/watch', 'ana', { id })).toMatchObject({ table: 'CASUAL-NEWROUND' });
    held.set(other, 'CASUAL-ABCDEFGH');
    room('CASUAL-ABCDEFGH').regulars.add(other);
    expect(await post('friends/watch', 'ana', { id })).toMatchObject({ table: 'CASUAL-ABCDEFGH' });
    around[other] = 'online';
    held.delete(other);
    expect(await post('friends/watch', 'ana', { id })).toMatchObject({ error: 'NOT_PLAYING' });
  });
});

describe('an account that is deleted', () => {
  it('is gone from every list and every party', async () => {
    await befriend('ana', 'ben');
    const [ana, ben] = [await page('ana'), await page('ben')];
    await post('party/invite', 'ana', { id: (await friend('ana', 'ben')).id });
    const res = await site.fetch(new Request(`${SITE}/api/account/me`, { method: 'DELETE', headers: { Cookie: cookies.ben, Origin: SITE, 'Content-Type': 'application/json' }, body: '{}' }), env) as Response;
    expect(res.status).toBe(200);
    expect(ben.open).toBe(false);
    expect(ana.state()).toMatchObject({ friends: [], party: null });
    expect(rows(db.db, 'SELECT * FROM friends')).toEqual([]);
  });
});

describe('a profile', () => {
  const profile = async (query: string, who: string | null = 'ana') => call(`/api/players/profile?${query}`, who);

  it('shows the numbers of the account at the seat, also to a guest', async () => {
    db.db.prepare("INSERT INTO account_seasons(account_id, season, rp, progress, version, updated_ms) VALUES ('ben', 'S1', 340, ?, 1, 1)")
      .run(JSON.stringify({ career: { hands: 120, won: 30, played: 50, showdowns: 20, showdownsWon: 11, folds: 9, goodFolds: 7, potBb: 88, best: null } }));
    room('CASUAL-ABCDEFGH').chairs.set('seat-ben', { kind: 'account', accountId: 'ben', name: 'ben', here: { hands: 34, won: 8 } });
    const expected = { name: 'ben', kind: 'player', rp: 340, career: { hands: 120, goodFolds: 7 }, here: { hands: 34, won: 8 }, relation: 'none', friendId: null };
    expect((await profile('table=CASUAL-ABCDEFGH&player=seat-ben')).profile).toMatchObject(expected);
    expect((await profile('table=CASUAL-ABCDEFGH&player=seat-ben', null)).profile).toMatchObject(expected);
    expect((await profile('table=CASUAL-ABCDEFGH&player=seat-ben', 'ben')).profile).toMatchObject({ kind: 'you', rp: 340 });
    expect((await profile('me=1', 'ben')).profile).toMatchObject({ kind: 'you', name: 'ben', rp: 340, here: null });
  });

  it('knows whether you are friends and is reached from the list as well', async () => {
    await befriend('ana', 'ben');
    const { id } = await friend('ana', 'ben');
    expect((await profile('table=CASUAL-ABCDEFGH&player=seat-ben')).profile).toMatchObject({ relation: 'friend', friendId: id });
    expect((await profile(`friend=${id}`)).profile).toMatchObject({ name: 'ben', relation: 'friend', friendId: id, here: null });
    expect(await profile(`friend=${id}`, 'cem')).toMatchObject({ status: 410 });
  });

  it('shows the league the Rangliste shows, for everybody on it and for an account among the best', async () => {
    const board = buildSeasonLeaderboard(null);
    expect(board[0].rank.id).toBe('meister');
    for (const r of board) {
      expect((await profile(new URLSearchParams({ season: r.name }).toString())).profile, r.name).toMatchObject({ rp: r.rp, league: r.rp > 0 ? r.rank.id : null });
    }
    const setRp = db.db.prepare("INSERT INTO account_seasons(account_id, season, rp, progress, version, updated_ms) VALUES ('ben', 'S1', ?, '{}', 1, 1) ON CONFLICT DO UPDATE SET rp = excluded.rp");
    await befriend('ana', 'ben');
    for (const [rp, league] of [[0, null], [412, 'silber'], [getRank('diamant').minRp - 1, 'platin'], [board[0].rp + 1, 'meister']] as const) {
      setRp.run(rp);
      expect((await profile('me=1', 'ben')).profile).toMatchObject({ rp, league });
      expect(await friend('ana', 'ben')).toMatchObject({ rp, league });
    }
  });

  it('of a guest has only the numbers of this table', async () => {
    room('CLUB-ABCDE').chairs.set('seat-guest', { kind: 'guest', name: 'Gast', here: { hands: 4, won: 2 } });
    expect((await profile('table=CLUB-ABCDE&player=seat-guest')).profile).toEqual({ name: 'Gast', kind: 'guest', rp: null, league: null, career: null, here: { hands: 4, won: 2 }, relation: 'none', friendId: null });
  });

  it('can be opened only so often from one address', async () => {
    lookWait = 12;
    expect(await profile(`season=${listed}`)).toMatchObject({ status: 429, error: 'RATE_LIMITED' });
  });

  it('is turned away when it asks for nothing we know', async () => {
    for (const q of ['', 'season=Niemand', 'friend=1', 'table=x&player=y', 'table=CLUB-ABCDE']) expect((await profile(q)).status).toBe(400);
    expect((await profile('table=CLUB-ABCDE&player=seat-none')).status).toBe(410);
    expect((await profile('me=1', null)).status).toBe(410);
  });
});

describe('nothing on the wire tells who is simulated', () => {
  const shapeOf = (value: unknown): unknown =>
    Array.isArray(value) ? value.slice(0, 1).map(shapeOf)
      : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shapeOf(v)]))
        : value === null ? 'null' : typeof value;

  it('in a list, a party or a profile', async () => {
    db.db.prepare("INSERT INTO account_seasons(account_id, season, rp, progress, version, updated_ms) VALUES ('ben', 'S1', 340, ?, 1, 1)")
      .run(JSON.stringify({ career: { hands: 120, won: 30, played: 50, showdowns: 20, showdownsWon: 11, folds: 9, goodFolds: 7, potBb: 88, best: { cards: ['AS', 'AH', 'KD', '9C', '4S'], score: 1 } } }));
    await befriend('ana', 'ben');
    await befriendListed('ana');
    const table = room('CASUAL-ABCDEFGH');
    table.chairs.set('seat-sim', { kind: 'simulated', name: listed, rpFloor: null, here: { hands: 3, won: 1 } });
    await page('ben');
    await page('ana');
    const [ben, sim] = [await friend('ana', 'ben'), await friend('ana', listed)];
    expect(shapeOf(sim)).toEqual(shapeOf(ben));
    expect(sim.id).toMatch(/^f_[A-Z0-9]{16}$/);
    expect(ben.id).toMatch(/^f_[A-Z0-9]{16}$/);
    const at = async (player: string) => shapeOf((await call(`/api/players/profile?table=CASUAL-ABCDEFGH&player=${player}`, 'ana')).profile);
    expect(await at('seat-sim')).toEqual(await at('seat-ben'));
    await post('party/invite', 'ana', { id: ben.id });
    await post('party/invite', 'ana', { id: sim.id });
    const { party } = await state('ana');
    expect(shapeOf(party!.members[2])).toEqual(shapeOf(party!.members[1]));
    expect(JSON.stringify([await state('ana'), sim])).not.toMatch(/sim|bot|PARTY-/);
  });
});
