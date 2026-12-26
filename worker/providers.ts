/** Google and Discord as OAuth providers: their addresses, and how a code of theirs becomes a player's identity. */
import { pkceChallenge } from './encoding';

export type ProviderId = 'google' | 'discord';
const PROVIDERS: readonly ProviderId[] = ['google', 'discord'];
export const isProvider = (v: string): v is ProviderId => (PROVIDERS as readonly string[]).includes(v);

export interface ProviderEnv {
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  /**
   * LOCAL QA ONLY (wrangler.local.jsonc): base URL of a mock OAuth server (scripts/qa/oauth-mock.mjs) that
   * replaces both providers' endpoints. Never set it in wrangler.jsonc.
   */
  OAUTH_MOCK_BASE?: string;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
type Json = Record<string, unknown>;

/** Who somebody is at a provider: its stable key, and a display name. */
export interface Identity { subject: string; name: string }
interface Credentials { id: string; secret: string }

interface ProviderSpec {
  authorize: string;
  token: string;
  user: string;
  scope: string;
  pkce: boolean;
  /** Stable subject and a display name from the provider's user response. */
  identity(body: Json): Identity | null;
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

function providerSpec(p: ProviderId, mockBase?: string): ProviderSpec {
  const m = mockBase?.replace(/\/$/, '');
  if (p === 'google') {
    return {
      authorize: m ? `${m}/google/authorize` : 'https://accounts.google.com/o/oauth2/v2/auth',
      token: m ? `${m}/google/token` : 'https://oauth2.googleapis.com/token',
      user: m ? `${m}/google/userinfo` : 'https://openidconnect.googleapis.com/v1/userinfo',
      scope: 'openid profile',
      pkce: true,
      identity: (b) => (typeof b.sub === 'string' && b.sub ? { subject: b.sub, name: text(b.given_name) || text(b.name) } : null),
    };
  }
  return {
    authorize: m ? `${m}/discord/authorize` : 'https://discord.com/oauth2/authorize',
    token: m ? `${m}/discord/token` : 'https://discord.com/api/oauth2/token',
    user: m ? `${m}/discord/users/@me` : 'https://discord.com/api/users/@me',
    scope: 'identify',
    pkce: false,
    identity: (b) => (typeof b.id === 'string' && b.id
      ? { subject: b.id, name: text(b.global_name) || text(b.username) }
      : null),
  };
}

export function credentials(env: ProviderEnv, p: ProviderId): Credentials | null {
  const id = p === 'google' ? env.GOOGLE_CLIENT_ID : env.DISCORD_CLIENT_ID;
  const secret = p === 'google' ? env.GOOGLE_CLIENT_SECRET : env.DISCORD_CLIENT_SECRET;
  return id && secret ? { id, secret } : null;
}

export const configuredProviders = (env: ProviderEnv) => PROVIDERS.filter(p => credentials(env, p));

const callbackUrl = (origin: string, p: ProviderId) => `${origin}/api/account/oauth/${p}/callback`;

/**
 * The page of the provider where the player says yes or no. For the app always with a question: another app on the phone
 * can open the same address, and without one it would be signed in before anybody saw a page.
 */
export async function consentPage(env: ProviderEnv, p: ProviderId, cred: Credentials, origin: string, state: string, verifier: string, forApp = false): Promise<string> {
  const spec = providerSpec(p, env.OAUTH_MOCK_BASE);
  const target = new URL(spec.authorize);
  target.searchParams.set('response_type', 'code');
  target.searchParams.set('client_id', cred.id);
  target.searchParams.set('redirect_uri', callbackUrl(origin, p));
  target.searchParams.set('scope', spec.scope);
  target.searchParams.set('state', state);
  target.searchParams.set('prompt', p === 'google' ? 'select_account' : forApp ? 'consent' : 'none');
  if (spec.pkce) {
    target.searchParams.set('code_challenge', await pkceChallenge(verifier));
    target.searchParams.set('code_challenge_method', 'S256');
  }
  return target.toString();
}

/** Swaps the code for the player's identity. Throws with the step that failed; the message never holds a token. */
export async function fetchIdentity(f: FetchLike, env: ProviderEnv, p: ProviderId, cred: Credentials, code: string,
  origin: string, verifier: string): Promise<Identity> {
  const spec = providerSpec(p, env.OAUTH_MOCK_BASE);
  const form = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: callbackUrl(origin, p), client_id: cred.id, client_secret: cred.secret });
  if (spec.pkce) form.set('code_verifier', verifier);
  const tokenRes = await f(spec.token, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: form.toString(),
  });
  if (!tokenRes.ok) throw new Error(`token endpoint answered ${tokenRes.status}`);
  const token: Json = await tokenRes.json();
  if (typeof token.access_token !== 'string') throw new Error('no access token in the answer');
  const userRes = await f(spec.user, { headers: { Authorization: `Bearer ${token.access_token}`, Accept: 'application/json' } });
  if (!userRes.ok) throw new Error(`user endpoint answered ${userRes.status}`);
  const user: Json = await userRes.json();
  const id = spec.identity(user);
  if (!id || id.subject.length > 255) throw new Error('no usable identity in the answer');
  return id;
}
