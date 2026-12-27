/** Bytes, random keys, hashes and signed tokens (JWT, ES256), as the accounts and the notifications need them. */
export type Bytes = Uint8Array<ArrayBuffer>;

export const utf8 = (text: string): Bytes => new Uint8Array(new TextEncoder().encode(text));
export const toBase64Url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const fromBase64Url = (text: string): Bytes => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export const randomKey = (bytes = 16): string => toBase64Url(crypto.getRandomValues(new Uint8Array(bytes)));
export const sha256 = async (text: string): Promise<Bytes> => new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(text)));
/** What a PKCE verifier is checked against (S256). */
export const pkceChallenge = async (verifier: string): Promise<string> => toBase64Url(await sha256(verifier));

const ES256 = { name: 'ECDSA', namedCurve: 'P-256' } as const;

export async function signedToken(head: Record<string, string>, claims: Record<string, string | number>, key: CryptoKey): Promise<string> {
  const part = (value: object) => toBase64Url(utf8(JSON.stringify(value)));
  const claim = `${part({ ...head, alg: 'ES256' })}.${part(claims)}`;
  const sign = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(claim)));
  return `${claim}.${toBase64Url(sign)}`;
}

export const keyFromJwk = (jwk: string): Promise<CryptoKey> => crypto.subtle.importKey('jwk', JSON.parse(jwk) as JsonWebKey, ES256, false, ['sign']);

/** The text of a .p8 file from Apple, with real line breaks or with `\n` written out. */
export function keyFromP8(p8: string): Promise<CryptoKey> {
  const body = p8.replace(/-----[^-]+-----/g, '').replace(/\\n|\s/g, '');
  return crypto.subtle.importKey('pkcs8', fromBase64Url(body), ES256, false, ['sign']);
}
