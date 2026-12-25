/**
 * Notifications for closed pages (Web Push): the message is encrypted for one browser (RFC 8291, aes128gcm) and handed to
 * the push service of its maker, signed with the key of this site (VAPID, RFC 8292).
 *   GET    /api/push                                         -> { key }      public key a browser subscribes with
 *   PUT    /api/push {endpoint, p256dh, auth, wants, visitor?} -> { ok }     new, or its switches changed
 *   DELETE /api/push {endpoint}                              -> { ok }
 */
import { ACCOUNT_UNREACHABLE, json, readJson } from '../party/http';
import type { D1Like, D1PreparedLike } from '../party/persistence/ingest';
import type { PushMessage, PushTopic, PushWants } from '../shared/push/types';
import { logFailure } from './logFailure';
import { visitorKey } from './visitor';

const SITE = 'https://pokertable.pokertable.workers.dev';
/** The push services of the browsers. The server calls no other address, whatever a page sends. */
const SERVICE = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/;
/** Devices of one visitor. The oldest one makes room. */
const MAX_DEVICES = 8;
const HOUR_S = 3600;

type Bytes = Uint8Array<ArrayBuffer>;
const utf8 = (text: string): Bytes => new Uint8Array(new TextEncoder().encode(text));
const join = (...parts: readonly Uint8Array[]): Bytes => {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all;
};
export const toBase64Url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const fromBase64Url = (text: string): Bytes => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export interface Device {
  endpoint: string;
  p256dh: string;
  auth: string;
}
export interface SiteKey {
  public: string;
  private: string;
}

async function derive(secret: Bytes, salt: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

/** Cloudflare names the results of its crypto more loosely than the browser, whose types the tests see. */
const as = <T>(value: unknown): T => value as T;
const rawKey = async (key: CryptoKey): Promise<Bytes> => new Uint8Array(as<ArrayBuffer>(await crypto.subtle.exportKey('raw', key)));

const CURVE = { name: 'ECDH', namedCurve: 'P-256' } as const;

/** The message as only this browser can read it. */
async function sealed(text: string, device: Device): Promise<Bytes> {
  const theirs = fromBase64Url(device.p256dh);
  const pair = as<CryptoKeyPair>(await crypto.subtle.generateKey(CURVE, true, ['deriveBits']));
  const ours = await rawKey(pair.publicKey);
  const their = await crypto.subtle.importKey('raw', theirs, CURVE, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits(as<Parameters<SubtleCrypto['deriveBits']>[0]>({ name: 'ECDH', public: their }), pair.privateKey, 256));
  const secret = await derive(shared, fromBase64Url(device.auth), join(utf8('WebPush: info\0'), theirs, ours), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const [cek, nonce] = await Promise.all([derive(secret, salt, utf8('Content-Encoding: aes128gcm\0'), 16), derive(secret, salt, utf8('Content-Encoding: nonce\0'), 12)]);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, join(utf8(text), new Uint8Array([2]))));
  // Salt, record size 4096, length of our key, our key, then the one record.
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, body);
}

/** Says to the push service who sends this. */
async function signature(endpoint: string, key: SiteKey, now: number): Promise<string> {
  const part = (value: object) => toBase64Url(utf8(JSON.stringify(value)));
  const claim = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * HOUR_S, sub: SITE })}`;
  const signer = await crypto.subtle.importKey('jwk', JSON.parse(key.private) as JsonWebKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sign = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signer, utf8(claim)));
  return `vapid t=${claim}.${toBase64Url(sign)}, k=${key.public}`;
}

export class PushBook {
  constructor(private readonly db: D1Like, private readonly send: typeof fetch = (...request) => fetch(...request)) {}

  /** Made once. Of two that are made at the same moment the first one counts. */
  async key(): Promise<SiteKey> {
    const read = () => this.db.prepare('SELECT public, private FROM push_key WHERE id = 1').first<SiteKey>();
    const known = await read();
    if (known) return known;
    const pair = as<CryptoKeyPair>(await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']));
    const open = toBase64Url(await rawKey(pair.publicKey));
    await this.db.prepare('INSERT INTO push_key(id, public, private) VALUES (1, ?1, ?2) ON CONFLICT DO NOTHING').bind(open, JSON.stringify(await crypto.subtle.exportKey('jwk', pair.privateKey))).run();
    return (await read())!;
  }

  async keep(device: Device, visitor: string, wants: PushWants, now: number): Promise<void> {
    await this.db.batch([
      this.db.prepare(`INSERT INTO push_subscriptions(endpoint, visitor, p256dh, auth, invites, evenings, hands, at_ms) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
        ON CONFLICT(endpoint) DO UPDATE SET visitor = excluded.visitor, p256dh = excluded.p256dh, auth = excluded.auth,
          invites = excluded.invites, evenings = excluded.evenings, hands = excluded.hands, at_ms = excluded.at_ms`)
        .bind(device.endpoint, visitor, device.p256dh, device.auth, Number(wants.invites), Number(wants.evenings), Number(wants.hands), now),
      this.db.prepare(`DELETE FROM push_subscriptions WHERE visitor = ?1 AND endpoint NOT IN
        (SELECT endpoint FROM push_subscriptions WHERE visitor = ?1 ORDER BY at_ms DESC, endpoint LIMIT ?2)`).bind(visitor, MAX_DEVICES),
    ]);
  }

  async drop(endpoint: string): Promise<void> {
    await this.db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?1').bind(endpoint).run();
  }

  /** Tells everybody in `visitors` who wants to hear about this. `seconds`: how long the message is worth something. Never throws. */
  async tell(visitors: readonly string[], topic: PushTopic, message: PushMessage, seconds: number, now = Date.now()): Promise<void> {
    if (!visitors.length) return;
    try {
      const { results } = await this.db.prepare(`SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE ${topic} = 1 AND visitor IN (SELECT value FROM json_each(?1))`)
        .bind(JSON.stringify(visitors)).all<Device>();
      if (!results.length) return;
      const key = await this.key();
      await Promise.all(results.map((device) => this.deliver(device, key, message, seconds, now)));
    } catch (err) {
      logFailure('push_failed', err, { topic });
    }
  }

  private async deliver(device: Device, key: SiteKey, message: PushMessage, seconds: number, now: number): Promise<void> {
    try {
      const { status } = await this.send(device.endpoint, {
        method: 'POST',
        headers: { Authorization: await signature(device.endpoint, key, now), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(seconds), Urgency: 'high' },
        body: await sealed(JSON.stringify(message), device),
        redirect: 'manual',
      });
      // The browser is gone, or its owner took the permission back.
      if (status === 404 || status === 410) await this.drop(device.endpoint);
      else if (status >= 300) logFailure('push_refused', new Error(`status ${status}`), { service: new URL(device.endpoint).hostname });
    } catch (err) {
      logFailure('push_not_sent', err, { service: new URL(device.endpoint).hostname });
    }
  }
}

function readDevice({ endpoint, p256dh, auth }: Record<string, unknown>): Device | null {
  if (typeof endpoint !== 'string' || typeof p256dh !== 'string' || typeof auth !== 'string' || endpoint.length > 1024) return null;
  if (!/^[\w-]{87}$/.test(p256dh) || !/^[\w-]{22}$/.test(auth) || !URL.canParse(endpoint)) return null;
  const { protocol, hostname, port } = new URL(endpoint);
  return protocol === 'https:' && !port && SERVICE.test(hostname) ? { endpoint, p256dh, auth } : null;
}

const fail = (code: string, status: number) => json({ error: code }, status);

/** `signedIn`: account id of the cookie, null for a guest, ACCOUNT_UNREACHABLE when nobody knows. */
export async function handlePush(request: Request, db: D1Like | undefined, signedIn: () => Promise<string | null>): Promise<Response> {
  if (!db) return fail('PUSH_OFF', 404);
  const book = new PushBook(db);
  try {
    if (request.method === 'GET') return json({ key: (await book.key()).public });
    if (request.method !== 'PUT' && request.method !== 'DELETE') return fail('METHOD_NOT_ALLOWED', 405);
    if (request.headers.get('Origin') !== new URL(request.url).origin) return fail('BAD_ORIGIN', 403);
    if (!(request.headers.get('Content-Type') ?? '').includes('application/json')) return fail('BAD_REQUEST', 415);
    const body = ((await readJson(request.body, 4096)) ?? {}) as Record<string, unknown>;
    if (request.method === 'DELETE') {
      if (typeof body.endpoint === 'string') await book.drop(body.endpoint);
      return json({ ok: true });
    }
    const account = await signedIn();
    if (account === ACCOUNT_UNREACHABLE) return fail('SERVER_ERROR', 503);
    const device = readDevice(body);
    const visitor = visitorKey(account, body.visitor);
    const wants = (body.wants ?? {}) as Partial<Record<PushTopic, unknown>>;
    if (!device || !visitor) return fail('BAD_REQUEST', 400);
    await book.keep(device, visitor, { invites: wants.invites === true, evenings: wants.evenings === true, hands: wants.hands === true }, Date.now());
    return json({ ok: true });
  } catch (err) {
    logFailure('push_error', err, { method: request.method });
    return fail('SERVER_ERROR', 503);
  }
}

/** For an account that is deleted. */
export const forgetPush = (db: D1Like, accountId: string): D1PreparedLike[] => [
  db.prepare(`DELETE FROM push_subscriptions WHERE visitor = 'a:' || ?1`).bind(accountId),
];
