import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppDevices, appDevices, handleAppPush } from '../worker/apns';
import { throughDoor, type AppCall } from '../worker/appDoor';
import { PushBook } from '../worker/push';
import { signedInAccount } from './support/account';
import { APPLE_ENV, isOurs, readToken } from './support/apple';
import { rows, sqliteD1, type FakeD1 } from './support/sqlite';

const SITE = 'https://unit.invalid';
const NOW = Date.now();
const MESSAGE = { title: 'Gleich ist Pokerabend', body: 'Los geht es um 20:00 Uhr.', path: '/abend/X', tag: 'abend-X' };
const ALL = { invites: true, evenings: true, hands: true };
const phone = (n: number) => n.toString(16).padStart(64, '0');

let db: FakeD1;
let sent: Array<{ url: string; headers: Headers; body: unknown }>;
let answers: Record<string, Response>;
let logs: string[];
const send = (async (url: string, init: RequestInit) => {
  sent.push({ url, headers: new Headers(init.headers), body: JSON.parse(String(init.body)) });
  const answer = answers[url.split('/').at(-1)!];
  if (answer === undefined) return new Response(null, { status: 200 });
  if (answer.status === 599) throw new Error(`could not fetch ${url}`);
  return answer;
}) as unknown as typeof fetch;
let devices: AppDevices;
let book: PushBook;
beforeEach(() => {
  db = sqliteD1();
  sent = [];
  answers = {};
  logs = [];
  vi.spyOn(console, 'error').mockImplementation((line) => void logs.push(String(line)));
  devices = appDevices(APPLE_ENV, db, send)!;
  book = new PushBook(db, send, devices);
});
afterEach(() => vi.restoreAllMocks());
const kept = () => rows<{ token: string }>(db.db, 'SELECT token FROM app_devices ORDER BY token').map((r) => r.token);

it('reaches every iPhone of whoever wants to hear about it once, test builds at their own address', async () => {
  await devices.keep({ token: phone(1), sandbox: false }, 'g:ana', null, ALL, NOW);
  await devices.keep({ token: phone(2), sandbox: true }, 'g:ana', null, ALL, NOW);
  await devices.keep({ token: phone(3), sandbox: false }, 'g:ana', null, { ...ALL, evenings: false }, NOW);
  await devices.keep({ token: phone(4), sandbox: false }, 'g:ben', null, ALL, NOW);
  await book.tell(['g:ana', 'g:ana'], 'evenings', MESSAGE, 900, NOW);
  expect(sent.map((s) => s.url).sort()).toEqual([`https://api.push.apple.com/3/device/${phone(1)}`, `https://api.sandbox.push.apple.com/3/device/${phone(2)}`]);
  expect(sent[0].body).toEqual({ aps: { alert: { title: MESSAGE.title, body: MESSAGE.body }, sound: 'default', 'thread-id': 'abend-X' }, path: '/abend/X' });
  expect(Object.fromEntries(sent[0].headers)).toMatchObject({
    'apns-topic': 'app.pokerclub.test', 'apns-push-type': 'alert', 'apns-priority': '10', 'apns-collapse-id': 'abend-X', 'apns-expiration': String(Math.floor(NOW / 1000) + 900),
  });
});

it('one key of the server for fifty minutes, whichever instance asks', async () => {
  await devices.keep({ token: phone(1), sandbox: false }, 'g:ana', null, ALL, NOW);
  const key = async (at: number, env = APPLE_ENV) => {
    await appDevices(env, db, send)!.tell(['g:ana'], 'hands', MESSAGE, 900, at);
    return sent.at(-1)!.headers.get('authorization')!.replace(/^bearer /, '');
  };
  const first = await key(NOW);
  expect(readToken(first)).toEqual([{ alg: 'ES256', kid: 'PUSHKEY123' }, { iss: 'TEAM123456', iat: Math.floor(NOW / 1000) }]);
  expect(await isOurs(first, 'push')).toBe(true);
  expect(await key(NOW + 49 * 60_000)).toBe(first);
  const next = await key(NOW + 50 * 60_000);
  expect(next).not.toBe(first);
  expect(readToken(await key(NOW + 51 * 60_000, { ...APPLE_ENV, APNS_KEY_ID: 'NEWKEY1234' }))[0].kid).toBe('NEWKEY1234');
});

it('forgets iPhones Apple does not know any more and keeps the others', async () => {
  for (let i = 1; i <= 6; i++) await devices.keep({ token: phone(i), sandbox: false }, 'g:ana', null, ALL, NOW);
  const says = (status: number, reason: string) => Response.json({ reason }, { status });
  Object.assign(answers, {
    [phone(1)]: says(410, 'ExpiredToken'), [phone(2)]: says(400, 'BadDeviceToken'), [phone(3)]: says(410, 'Unregistered'),
    [phone(4)]: says(403, 'InvalidProviderToken'), [phone(5)]: { status: 599 } as Response,
  });
  await book.tell(['g:ana'], 'evenings', MESSAGE, 900, NOW);
  expect(kept()).toEqual([phone(4), phone(5), phone(6)]);
  expect(logs.join('')).toContain('InvalidProviderToken');
  for (let i = 1; i <= 6; i++) expect(logs.join('')).not.toContain(phone(i));
});

it('keeps eight iPhones of a visitor, and one iPhone belongs to one visitor', async () => {
  for (let i = 1; i <= 9; i++) await devices.keep({ token: phone(i), sandbox: false }, 'g:ana', null, ALL, NOW + i);
  expect(kept()).toHaveLength(8);
  expect(kept()).not.toContain(phone(1));
  await devices.keep({ token: phone(9), sandbox: false }, 'g:ben', null, ALL, NOW + 10);
  await book.tell(['g:ana', 'g:ben'], 'hands', MESSAGE, 900, NOW);
  expect(sent.filter((s) => s.url.endsWith(phone(9)))).toHaveLength(1);
});

it('browsers are told whatever happens to the iPhones, and without Apple nobody asks for them', async () => {
  db.db.exec('DROP TABLE app_devices');
  const endpoint = 'https://fcm.googleapis.com/fcm/send/desk';
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const p256dh = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('base64url');
  const told: string[] = [];
  const web = (async (url: string) => (told.push(url), new Response(null, { status: 201 }))) as unknown as typeof fetch;
  await new PushBook(db, web).keep({ endpoint, p256dh, auth: Buffer.alloc(16).toString('base64url') }, 'a:ana', ALL, NOW);
  await new PushBook(db, web, devices).tell(['a:ana'], 'hands', MESSAGE, 900, NOW);
  expect(told).toEqual([endpoint]);
  logs = [];
  await new PushBook(db, web, appDevices({}, db)).tell(['a:ana'], 'hands', MESSAGE, 900, NOW);
  expect([told.length, logs]).toEqual([2, []]);
});

const ask = async (method: string, body?: object, bearer?: string, env: object = APPLE_ENV, origin = 'capacitor://localhost') => {
  const sending = new Request(`${SITE}/api/push/app`, { method, headers: { Origin: origin, 'Content-Type': 'application/json', ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const inside = (throughDoor(sending) as AppCall | null)?.request ?? sending;
  const answer = await handleAppPush(inside, env, db, NOW);
  return { status: answer.status, body: await answer.json() };
};

it('an iPhone hears about an account as long as the session lasts that signed it in', async () => {
  const bearer = (await signedInAccount(db, 'ana')).split('=')[1];
  const put = { token: phone(10).toUpperCase(), sandbox: true, wants: { invites: true } };
  expect((await ask('PUT', put, bearer)).status).toBe(200);
  expect(rows(db.db, 'SELECT token, sandbox, visitor, invites, evenings, hands FROM app_devices')).toEqual([{ token: phone(10), sandbox: 1, visitor: 'a:ana', invites: 1, evenings: 0, hands: 0 }]);
  await book.tell(['a:ana'], 'invites', MESSAGE, 900, NOW);
  expect(sent).toHaveLength(1);
  db.db.exec('UPDATE sessions SET revoked_ms = 5');
  await book.tell(['a:ana'], 'invites', MESSAGE, 900, NOW);
  expect(sent).toHaveLength(1);
  // Signed out it goes on as a guest.
  expect((await ask('PUT', { ...put, visitor: 'guest-of-this-phone' }, bearer)).status).toBe(200);
  expect(rows(db.db, 'SELECT visitor, session_hash FROM app_devices')).toEqual([{ visitor: 'g:guest-of-this-phone', session_hash: null }]);
  expect((await ask('DELETE', { token: phone(10) })).status).toBe(200);
  expect(kept()).toEqual([]);
});

it('refuses what is no iPhone, nobody, or a strange page, and is off without keys', async () => {
  const good = { token: phone(1), sandbox: false, wants: ALL, visitor: 'guest-of-this-phone' };
  for (const bad of [{ token: 'x' }, { token: `${phone(1)}/../` }, { token: 5 }, { sandbox: 'no' }, { visitor: 'x' }]) expect((await ask('PUT', { ...good, ...bad })).status).toBe(400);
  expect((await ask('PUT', good, undefined, APPLE_ENV, 'https://evil.invalid')).status).toBe(403);
  expect((await ask('GET')).body).toEqual({ on: true });
  for (const key of ['APPLE_TEAM_ID', 'APPLE_BUNDLE_ID', 'APNS_KEY_ID', 'APNS_PRIVATE_KEY']) {
    const env = { ...APPLE_ENV, [key]: undefined };
    expect((await ask('GET', undefined, undefined, env)).body).toEqual({ on: false });
    expect((await ask('PUT', good, undefined, env)).status).toBe(404);
  }
  expect(kept()).toEqual([]);
});
