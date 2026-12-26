/** Apple as a stand-in: signs identity tokens, exchanges codes, hears about deleted accounts. */
import { createPrivateKey, generateKeyPairSync, sign, webcrypto } from 'node:crypto';
import { sha256Hex } from '../../party/persistence/digest';
import type { FetchLike } from '../../worker/providers';

const p8 = () => generateKeyPairSync('ec', { namedCurve: 'P-256' });
const text = (key: ReturnType<typeof p8>) => String(key.privateKey.export({ type: 'pkcs8', format: 'pem' }));
const signInKey = p8();
const pushKey = p8();
export const APPLE_ENV = {
  APPLE_TEAM_ID: 'TEAM123456', APPLE_BUNDLE_ID: 'app.pokerclub.test',
  APPLE_KEY_ID: 'SIGNINKEY1', APPLE_PRIVATE_KEY: text(signInKey),
  APNS_KEY_ID: 'PUSHKEY123', APNS_PRIVATE_KEY: text(pushKey),
};

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
export const readToken = (token: string) => token.split('.').slice(0, 2).map((p) => JSON.parse(Buffer.from(p, 'base64url').toString()) as Record<string, unknown>);

/** Whether our key signed this, checked with another library than the server's. */
export async function isOurs(token: string, which: 'signIn' | 'push'): Promise<boolean> {
  const { publicKey } = which === 'push' ? pushKey : signInKey;
  const key = await webcrypto.subtle.importKey('jwk', publicKey.export({ format: 'jwk' }), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  const [head, claims, mark] = token.split('.');
  return webcrypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, Buffer.from(mark, 'base64url'), Buffer.from(`${head}.${claims}`));
}

export function apple(now: number) {
  const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const stranger = generateKeyPairSync('rsa', { modulusLength: 2048 });
  /** code -> whose it is. */
  const codes = new Map<string, string>();
  const calls: Array<{ url: string; form: URLSearchParams }> = [];
  const state = { revoke: 200 };
  let made = 0;

  const identityToken = (sub: string, { claims = {}, head = {}, forged = false, nonce = 'nonce' }: { claims?: object; head?: object; forged?: boolean; nonce?: string } = {}) => {
    const said = `${b64({ alg: 'RS256', kid: 'K1', ...head })}.${b64({ iss: 'https://appleid.apple.com', aud: APPLE_ENV.APPLE_BUNDLE_ID, sub, iat: now / 1000, exp: now / 1000 + 600, nonce: sha256Hex(nonce), email: 'same@mail.invalid', ...claims })}`;
    const key = createPrivateKey((forged ? stranger : rsa).privateKey.export({ type: 'pkcs8', format: 'pem' }));
    return `${said}.${sign('sha256', Buffer.from(said), key).toString('base64url')}`;
  };

  const f: FetchLike = async (url, init) => {
    const form = new URLSearchParams(typeof init?.body === 'string' ? init.body : '');
    calls.push({ url, form });
    if (url.endsWith('/auth/keys')) return Response.json({ keys: [{ ...rsa.publicKey.export({ format: 'jwk' }), kid: 'K1', use: 'sig', alg: 'RS256' }] });
    if (url.endsWith('/auth/revoke')) return new Response(null, { status: state.revoke });
    const sub = codes.get(form.get('code')!);
    codes.delete(form.get('code')!);
    return sub ? Response.json({ access_token: 'a', refresh_token: `refresh-${sub}`, id_token: identityToken(sub) }) : Response.json({ error: 'invalid_grant' }, { status: 400 });
  };

  return {
    f, calls, state, identityToken,
    /** What the iPhone hands over after the player said yes. */
    yes(sub: string, how: Parameters<typeof identityToken>[1] = {}) {
      const authorizationCode = `code-${++made}`;
      codes.set(authorizationCode, sub);
      return { identityToken: identityToken(sub, how), authorizationCode, nonce: 'nonce' };
    },
  };
}
