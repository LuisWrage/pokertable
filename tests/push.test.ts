import { createDecipheriv, createECDH, hkdfSync, webcrypto } from 'node:crypto';
import { beforeEach, expect, it } from 'vitest';
import type { PushMessage } from '../shared/push/types';
import { D1HandShelf } from '../worker/handShelf';
import { fromBase64Url, toBase64Url } from '../worker/encoding';
import { forgetPush, handlePush, PushBook } from '../worker/push';
import { addAccount } from './support/account';
import { rows, sqliteD1, type FakeD1 } from './support/sqlite';

/** A browser with its own key: it can read what was sealed for it. */
function browser(name: string) {
  const ecdh = createECDH('prime256v1');
  const p256dh = ecdh.generateKeys();
  const auth = Buffer.alloc(16, name);
  return {
    device: { endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, p256dh: toBase64Url(p256dh), auth: toBase64Url(auth) },
    /** RFC 8291, the receiving side, written with another library than the server's. */
    read(body: Uint8Array): PushMessage {
      const data = Buffer.from(body);
      const [salt, ours, record] = [data.subarray(0, 16), data.subarray(21, 86), data.subarray(86)];
      expect([data.readUInt32BE(16), data[20]]).toEqual([4096, 65]);
      const derive = (key: Buffer, s: Buffer, info: Buffer | string, length: number) => Buffer.from(hkdfSync('sha256', key, s, info, length));
      const secret = derive(ecdh.computeSecret(ours), auth, Buffer.concat([Buffer.from('WebPush: info\0'), p256dh, ours]), 32);
      const open = createDecipheriv('aes-128-gcm', derive(secret, salt, 'Content-Encoding: aes128gcm\0', 16), derive(secret, salt, 'Content-Encoding: nonce\0', 12));
      open.setAuthTag(record.subarray(-16));
      const text = Buffer.concat([open.update(record.subarray(0, -16)), open.final()]);
      expect(text.at(-1)).toBe(2);
      return JSON.parse(text.subarray(0, -1).toString()) as PushMessage;
    },
  };
}

const MESSAGE = { title: 'Gleich ist Pokerabend', body: 'Los geht es um 20:00 Uhr.', path: '/abend/X', tag: 'x' };
const NOW = Date.UTC(2026, 11, 25, 12);
const ALL = { invites: true, evenings: true, hands: true };
let db: FakeD1;
let sent: Array<{ url: string; init: RequestInit }>;
let answers: Record<string, number>;
let book: PushBook;
beforeEach(() => {
  db = sqliteD1();
  sent = [];
  answers = {};
  book = new PushBook(db, (async (url: string, init: RequestInit) => {
    sent.push({ url, init });
    return new Response(null, { status: answers[url] ?? 201 });
  }) as unknown as typeof fetch);
});

it('reaches every device of whoever wants to hear about it, readable for that device alone', async () => {
  const [phone, desk, other] = ['phone', 'desk', 'other'].map(browser);
  await book.keep(phone.device, 'a:ana', ALL, NOW);
  await book.keep(desk.device, 'a:ana', { ...ALL, evenings: false }, NOW);
  await book.keep(other.device, 'a:ben', ALL, NOW);
  await book.tell(['a:ana'], 'evenings', MESSAGE, 900, NOW);
  expect(sent.map((s) => s.url)).toEqual([phone.device.endpoint]);
  expect(phone.read(sent[0].init.body as Uint8Array)).toEqual(MESSAGE);
  expect(() => other.read(sent[0].init.body as Uint8Array)).toThrow();
});

it('is signed with the one key of the site', async () => {
  const phone = browser('phone');
  await book.keep(phone.device, 'a:ana', ALL, NOW);
  await book.tell(['a:ana'], 'hands', MESSAGE, 900, NOW);
  const { public: key } = await new PushBook(db).key();
  const [, token, k] = /^vapid t=([^,]+), k=(.+)$/.exec(new Headers(sent[0].init.headers).get('Authorization')!)!;
  expect(k).toBe(key);
  const [head, claim, sign] = token.split('.');
  expect(JSON.parse(Buffer.from(claim, 'base64url').toString())).toMatchObject({ aud: 'https://fcm.googleapis.com', exp: NOW / 1000 + 43200 });
  const verifier = await webcrypto.subtle.importKey('raw', fromBase64Url(key), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  expect(await webcrypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, verifier, fromBase64Url(sign), Buffer.from(`${head}.${claim}`))).toBe(true);
});

it('forgets a device that is gone and carries on with the others', async () => {
  const [phone, desk] = ['phone', 'desk'].map(browser);
  await book.keep(phone.device, 'a:ana', ALL, NOW);
  await book.keep(desk.device, 'a:ana', ALL, NOW);
  answers[phone.device.endpoint] = 410;
  await book.tell(['a:ana'], 'evenings', MESSAGE, 900, NOW);
  expect(sent).toHaveLength(2);
  expect(rows(db.db, 'SELECT endpoint FROM push_subscriptions')).toEqual([{ endpoint: desk.device.endpoint }]);
  await db.batch(forgetPush(db, 'ana'));
  expect(rows(db.db, 'SELECT endpoint FROM push_subscriptions')).toEqual([]);
});

it('takes subscriptions of known push services only', async () => {
  const SITE = 'https://unit.invalid';
  const put = async (body: object, who: string | null = 'ana', origin = SITE) =>
    (await handlePush(new Request(`${SITE}/api/push`, { method: 'PUT', body: JSON.stringify(body), headers: { Origin: origin, 'Content-Type': 'application/json' } }), db, async () => who)).status;
  const { device } = browser('phone');
  expect(await put({ ...device, wants: { evenings: true } })).toBe(200);
  expect(rows(db.db, 'SELECT visitor, invites, evenings, hands FROM push_subscriptions')).toEqual([{ visitor: 'a:ana', invites: 0, evenings: 1, hands: 0 }]);
  for (const endpoint of ['https://evil.invalid/x', 'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.invalid/x', 'https://fcm.googleapis.com:8443/x']) expect(await put({ ...device, endpoint })).toBe(400);
  expect(await put({ ...device, p256dh: 'short' })).toBe(400);
  expect(await put(device, null)).toBe(400);
  expect(await put(device, 'ana', 'https://other.invalid')).toBe(403);
});

it('tells the one who shared a hand about answers, once in an hour and never about their own', async () => {
  for (const id of ['ana', 'ben']) addAccount(db, id);
  db.db.exec(`INSERT INTO friends(id, account_id, other_key, state, since_ms) VALUES ('f', 'ana', 'ben', 'friend', 1)`);
  const shelf = new D1HandShelf(db);
  const { id } = await shelf.put({ v: 1, at: NOW, maxSeats: 6, sb: 5, bb: 10, dealer: 0, sbSeat: 0, bbSeat: 1, board: [], seats: [{ seat: 0, name: 'ana', stack: 100 }, { seat: 1, name: 'ben', stack: 100 }], actions: [], wins: [{ seat: 0, chips: 15 }] },
    new Map([[0, { kind: 'account', accountId: 'ana', name: 'ana', here: { hands: 1, won: 0 } }]]), NOW);
  const told: Array<[string[], string]> = [];
  const push = { tell: async (to: readonly string[], _topic: string, m: PushMessage) => void told.push([[...to], m.title]) };
  await shelf.tellSharer(id, 'a:ana', push, NOW);
  await shelf.tellSharer(id, 'a:ben', push, NOW);
  await shelf.tellSharer(id, 'g:browser-of-somebody', push, NOW + 1000);
  await shelf.tellSharer(id, 'g:browser-of-somebody', push, NOW + 3600_000);
  expect(told).toEqual([[['a:ana'], 'ben hat auf deine Hand geantwortet'], [['a:ana'], 'Jemand hat auf deine Hand geantwortet']]);
});
