/**
 * Sign in with Apple, as the iOS app does it: the iPhone hands over an identity token, which Apple signed for this app and
 * this one try (nonce), and a code. The code is exchanged for a refresh token: that proves the sign-in is happening now,
 * and with it Apple is told when the account is deleted.
 */
import { sha256Hex } from '../party/persistence/digest';
import { fromBase64Url, keyFromP8, signedToken, utf8 } from './encoding';
import { logFailure } from './logFailure';
import type { FetchLike } from './providers';

export interface AppleAppEnv {
  /** Worker secrets, like the keys of the providers. Without them the app offers nothing that needs Apple. */
  APPLE_TEAM_ID?: string;
  APPLE_BUNDLE_ID?: string;
}
export interface AppleSignInEnv extends AppleAppEnv {
  APPLE_KEY_ID?: string;
  /** Text of the .p8 file. */
  APPLE_PRIVATE_KEY?: string;
}

const APPLE = 'https://appleid.apple.com';
const ANSWER_MS = 8000;
type Json = Record<string, unknown>;

interface App { team: string; bundle: string; keyId: string; key: string }

/** Null: not set up. */
export function appleSignIn(env: AppleSignInEnv): App | null {
  const { APPLE_TEAM_ID: team, APPLE_BUNDLE_ID: bundle, APPLE_KEY_ID: keyId, APPLE_PRIVATE_KEY: key } = env;
  return team && bundle && keyId && key ? { team, bundle, keyId, key } : null;
}

/** One part of a signed token. The error does not repeat what it could not read. */
function readPart(part: string | undefined): Json {
  try {
    const value = JSON.parse(new TextDecoder().decode(fromBase64Url(part ?? ''))) as unknown;
    if (value && typeof value === 'object') return value as Json;
  } catch { /* said below */ }
  throw new Error('identity token is not readable');
}

async function readAnswer(answer: Response, what: string): Promise<Json> {
  if (!answer.ok) throw new Error(`${what} answered ${answer.status}`);
  const body = await answer.json().catch(() => null);
  if (!body || typeof body !== 'object') throw new Error(`${what} gave no usable answer`);
  return body as Json;
}

/** The player's key at Apple, or an error that names what is wrong with the token. */
async function verifiedSubject(f: FetchLike, app: App, token: string, nonce: string, now: number): Promise<string> {
  const [head, claims, sign, ...more] = token.split('.');
  const { alg, kid } = readPart(head);
  if (alg !== 'RS256' || typeof kid !== 'string' || !sign || more.length) throw new Error('identity token has the wrong form');
  const { keys } = await readAnswer(await f(`${APPLE}/auth/keys`, { signal: AbortSignal.timeout(ANSWER_MS) }), 'keys endpoint');
  const jwk = (Array.isArray(keys) ? (keys as Json[]) : []).find((k) => k.kid === kid && k.kty === 'RSA');
  if (!jwk) throw new Error('identity token was signed with an unknown key');
  const RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } as const;
  const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: String(jwk.n), e: String(jwk.e) }, RSA, false, ['verify']);
  if (!(await crypto.subtle.verify(RSA, key, fromBase64Url(sign), utf8(`${head}.${claims}`)))) throw new Error('identity token is not from Apple');
  const said = readPart(claims);
  if (said.iss !== APPLE || said.aud !== app.bundle) throw new Error('identity token is for somebody else');
  if (typeof said.exp !== 'number' || said.exp * 1000 <= now) throw new Error('identity token is too old');
  if (said.nonce !== sha256Hex(nonce)) throw new Error('identity token belongs to another try');
  if (typeof said.sub !== 'string' || !said.sub || said.sub.length > 255) throw new Error('identity token names nobody');
  return said.sub;
}

/** Signs in to Apple as this app. */
async function form(app: App, now: number, fields: Record<string, string>): Promise<RequestInit> {
  const at = Math.floor(now / 1000);
  const secret = await signedToken({ kid: app.keyId }, { iss: app.team, iat: at, exp: at + 300, aud: APPLE, sub: app.bundle }, await keyFromP8(app.key));
  return {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, signal: AbortSignal.timeout(ANSWER_MS),
    body: new URLSearchParams({ client_id: app.bundle, client_secret: secret, ...fields }).toString(),
  };
}

/** Who signed in with Apple. Throws with the step that failed; the message never holds a token. */
export async function appleIdentity(f: FetchLike, app: App, sent: { identityToken: string; authorizationCode: string; nonce: string }, now: number):
Promise<{ subject: string; refreshToken: string }> {
  const subject = await verifiedSubject(f, app, sent.identityToken, sent.nonce, now);
  const answer = await readAnswer(await f(`${APPLE}/auth/token`, await form(app, now, { grant_type: 'authorization_code', code: sent.authorizationCode })), 'token endpoint');
  if (typeof answer.refresh_token !== 'string' || typeof answer.id_token !== 'string') throw new Error('no refresh token in the answer');
  // Straight from Apple, so its signature needs no second look: the code has to be the same person's.
  if (readPart(answer.id_token.split('.')[1]).sub !== subject) throw new Error('code belongs to somebody else');
  return { subject, refreshToken: answer.refresh_token };
}

/** Tells Apple that this player's account is gone. Never throws. */
export async function revokeApple(f: FetchLike, env: AppleSignInEnv, refreshToken: string, now: number): Promise<void> {
  try {
    const app = appleSignIn(env);
    if (!app) throw new Error('Sign in with Apple is not set up');
    const { ok, status } = await f(`${APPLE}/auth/revoke`, await form(app, now, { token: refreshToken, token_type_hint: 'refresh_token' }));
    if (!ok) throw new Error(`revoke endpoint answered ${status}`);
  } catch (err) {
    logFailure('apple_revoke_failed', err);
  }
}
