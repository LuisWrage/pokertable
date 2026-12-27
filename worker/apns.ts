/**
 * Notifications for the iOS app, through Apple's push service (APNs). The iPhones stand next to the browsers of push.ts:
 * same visitors, same topics, and `PushBook.tell` reaches both.
 *   GET    /api/push/app                                  -> { on }
 *   PUT    /api/push/app {token, sandbox, wants, visitor?} -> { ok }     new, or its switches or its player changed
 *   DELETE /api/push/app {token}                           -> { ok }
 * Only for requests through the door of the app. Off (404) without the keys; needs migration 0016.
 */
import { json, readJson } from '../party/http';
import type { D1Like } from '../party/persistence/ingest';
import type { PushMessage, PushTopic, PushWants } from '../shared/push/types';
import type { AppleAppEnv } from './appleSignIn';
import { type Bytes, keyFromP8, signedToken } from './encoding';
import { logFailure } from './logFailure';
import { sessionAccount } from './sessions';
import { readWants, visitorKey } from './visitor';

export interface AppPushEnv extends AppleAppEnv {
  APNS_KEY_ID?: string;
  /** Text of the .p8 file. */
  APNS_PRIVATE_KEY?: string;
}

const HOST = { live: 'https://api.push.apple.com', sandbox: 'https://api.sandbox.push.apple.com' } as const;
/** iPhones of one visitor. The oldest one makes room. */
const MAX_DEVICES = 8;
/** Apple takes a provider token for an hour and wants no new one within twenty minutes. */
const TOKEN_MS = 50 * 60_000;
const MAX_COLLAPSE_ID = 64;
const DEVICE = /^[0-9a-f]{64,200}$/;
/** Apple's words for an iPhone that cannot be reached with this token any more. */
const GONE: ReadonlySet<unknown> = new Set(['BadDeviceToken', 'Unregistered']);

interface Keys { team: string; bundle: string; keyId: string; key: string }
interface Phone { token: string; sandbox: number; at_ms: number }

export class AppDevices {
  constructor(private readonly db: D1Like, private readonly keys: Keys, private readonly send: typeof fetch = (...request) => fetch(...request)) {}

  /** `session`: the one that says the visitor is this account, null for a guest. */
  async keep(phone: { token: string; sandbox: boolean }, visitor: string, session: Bytes | null, wants: PushWants, now: number): Promise<void> {
    await this.db.batch([
      this.db.prepare(`INSERT INTO app_devices(token, sandbox, visitor, session_hash, invites, evenings, hands, at_ms) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
        ON CONFLICT(token) DO UPDATE SET sandbox = excluded.sandbox, visitor = excluded.visitor, session_hash = excluded.session_hash,
          invites = excluded.invites, evenings = excluded.evenings, hands = excluded.hands, at_ms = excluded.at_ms`)
        .bind(phone.token, Number(phone.sandbox), visitor, session, Number(wants.invites), Number(wants.evenings), Number(wants.hands), now),
      this.db.prepare(`DELETE FROM app_devices WHERE visitor = ?1 AND token NOT IN
        (SELECT token FROM app_devices WHERE visitor = ?1 ORDER BY at_ms DESC, token LIMIT ?2)`).bind(visitor, MAX_DEVICES),
    ]);
  }

  async drop(token: string): Promise<void> {
    await this.db.prepare('DELETE FROM app_devices WHERE token = ?1').bind(token).run();
  }

  /** Never throws. */
  async tell(visitors: readonly string[], topic: PushTopic, message: PushMessage, seconds: number, now: number): Promise<void> {
    try {
      const { results } = await this.db.prepare(`SELECT token, sandbox, at_ms FROM app_devices d WHERE ${topic} = 1 AND visitor IN (SELECT value FROM json_each(?1))
        AND (session_hash IS NULL OR EXISTS (SELECT 1 FROM sessions s WHERE s.token_hash = d.session_hash AND s.revoked_ms IS NULL AND s.expires_ms > ?2))`)
        .bind(JSON.stringify(visitors), now).all<Phone>();
      if (!results.length) return;
      const provider = await this.providerToken(now);
      await Promise.all(results.map((phone) => this.deliver(phone, provider, message, seconds, now)));
    } catch (err) {
      logFailure('app_push_failed', err, { topic });
    }
  }

  /** Of two that are made at the same moment the first one counts. */
  private async providerToken(now: number): Promise<string> {
    const { keyId, team, key } = this.keys;
    const read = () => this.db.prepare('SELECT token FROM apns_token WHERE id = 1 AND key_id = ?1 AND issued_ms > ?2').bind(keyId, now - TOKEN_MS).first<{ token: string }>();
    const known = await read();
    if (known) return known.token;
    const made = await signedToken({ kid: keyId }, { iss: team, iat: Math.floor(now / 1000) }, await keyFromP8(key));
    await this.db.prepare(`INSERT INTO apns_token(id, key_id, token, issued_ms) VALUES (1, ?1, ?2, ?3) ON CONFLICT(id) DO UPDATE SET
      key_id = excluded.key_id, token = excluded.token, issued_ms = excluded.issued_ms WHERE key_id <> excluded.key_id OR issued_ms <= ?4`)
      .bind(keyId, made, now, now - TOKEN_MS).run();
    return (await read())?.token ?? made;
  }

  /** What fails is told without the address, which holds the token of the iPhone. */
  private async deliver(phone: Phone, provider: string, { title, body, path, tag }: PushMessage, seconds: number, now: number): Promise<void> {
    let answer: Response;
    try {
      answer = await this.send(`${phone.sandbox ? HOST.sandbox : HOST.live}/3/device/${phone.token}`, {
        method: 'POST',
        headers: {
          authorization: `bearer ${provider}`, 'apns-topic': this.keys.bundle, 'apns-push-type': 'alert', 'apns-priority': '10',
          'apns-expiration': String(Math.floor(now / 1000) + Math.round(seconds)), 'apns-collapse-id': tag.slice(0, MAX_COLLAPSE_ID), 'Content-Type': 'application/json',
        },
        body: JSON.stringify({ aps: { alert: { title, body }, sound: 'default', 'thread-id': tag }, path }),
      });
    } catch {
      return logFailure('app_push_not_sent', new Error('no answer from Apple'));
    }
    if (answer.ok) return;
    const said = ((await answer.json().catch(() => null)) ?? {}) as { reason?: unknown };
    // The app is gone, or its owner took the permission back. A device that came back meanwhile stays.
    if (answer.status === 410 || GONE.has(said.reason)) await this.db.prepare('DELETE FROM app_devices WHERE token = ?1 AND at_ms = ?2').bind(phone.token, phone.at_ms).run();
    else logFailure('app_push_refused', new Error(`status ${answer.status}`), { reason: typeof said.reason === 'string' && /^\w{1,40}$/.test(said.reason) ? said.reason : null });
  }
}

/** Null: not set up. */
export function appDevices(env: AppPushEnv, db: D1Like, send?: typeof fetch): AppDevices | null {
  const { APPLE_TEAM_ID: team, APPLE_BUNDLE_ID: bundle, APNS_KEY_ID: keyId, APNS_PRIVATE_KEY: key } = env;
  return team && bundle && keyId && key ? new AppDevices(db, { team, bundle, keyId, key }, send) : null;
}

const fail = (code: string, status: number) => json({ error: code }, status);

export async function handleAppPush(request: Request, env: AppPushEnv, db: D1Like | undefined, now = Date.now()): Promise<Response> {
  const devices = db ? appDevices(env, db) : null;
  if (request.method === 'GET') return json({ on: !!devices });
  if (!db || !devices) return fail('PUSH_OFF', 404);
  if (request.method !== 'PUT' && request.method !== 'DELETE') return fail('METHOD_NOT_ALLOWED', 405);
  const url = new URL(request.url);
  if (request.headers.get('Origin') !== url.origin) return fail('BAD_ORIGIN', 403);
  if (!(request.headers.get('Content-Type') ?? '').includes('application/json')) return fail('BAD_REQUEST', 415);
  try {
    const body = ((await readJson(request.body, 4096)) ?? {}) as Record<string, unknown>;
    const token = typeof body.token === 'string' ? body.token.toLowerCase() : '';
    if (!DEVICE.test(token)) return fail('BAD_REQUEST', 400);
    if (request.method === 'DELETE') {
      await devices.drop(token);
      return json({ ok: true });
    }
    const session = await sessionAccount(request, url.protocol === 'https:', db, now);
    const visitor = visitorKey(session?.id ?? null, body.visitor);
    if (typeof body.sandbox !== 'boolean' || !visitor) return fail('BAD_REQUEST', 400);
    await devices.keep({ token, sandbox: body.sandbox }, visitor, session?.hash ?? null, readWants(body.wants), now);
    return json({ ok: true });
  } catch (err) {
    logFailure('app_push_error', err, { method: request.method });
    return fail('SERVER_ERROR', 503);
  }
}
