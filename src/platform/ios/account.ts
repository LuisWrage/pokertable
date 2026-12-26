/**
 * Signing in inside the app (worker/appAccounts.ts): Google and Discord in the browser window the system lends, Apple in the
 * system's own sheet. Whoever holds the verifier gets the session, so a code that ends up elsewhere is worth nothing.
 */
import type { ProviderId, ReturnResult } from '../../account/accountSync';
import { APP_SCHEME } from '../../../shared/app/contract';
import { askServer, type Question, type ServerAnswer } from '../../utils/ownServer';
import { PokerClub } from './pokerClub';
import { site } from './server';
import { dropSession, keepSession, sessionToken } from './session';

const digest = async (text: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
const base64Url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
const secret = () => base64Url(crypto.getRandomValues(new Uint8Array(32)));

/** Keeps the session the server gave and says how the sign-in ended. */
async function finish(answer: ServerAnswer): Promise<ReturnResult> {
  if (answer.kind === 'off') return 'aus';
  if (answer.kind === 'refused' && answer.status === 401) return 'abgemeldet';
  if (answer.kind !== 'ok') return 'fehler';
  const { token, result } = answer.body as { token: string | null; result: ReturnResult };
  if (token) await keepSession(token);
  return result;
}

async function inBrowser(provider: ProviderId, link: boolean): Promise<ReturnResult> {
  const verifier = secret();
  const ask = new URLSearchParams({ app: '1', challenge: base64Url(await digest(verifier)) });
  if (link) {
    const ticket = await askServer('/api/account/app/link', { method: 'POST', body: {} });
    if (ticket.kind !== 'ok') return finish(ticket);
    ask.set('link', (ticket.body as { ticket: string }).ticket);
  }
  const { url } = await PokerClub.webSignIn({ url: `${site()}/api/account/oauth/${provider}/start?${ask}`, scheme: APP_SCHEME });
  const back = new URL(url).searchParams;
  const code = back.get('code');
  if (!code) return (back.get('ergebnis') as ReturnResult | null) ?? 'fehler';
  return finish(await askServer('/api/account/app/token', { method: 'POST', body: { code, verifier } }));
}

async function withApple(link: boolean): Promise<ReturnResult> {
  const nonce = secret();
  const { name, ...proof } = await PokerClub.appleSignIn({ nonce: hex(await digest(nonce)) });
  return finish(await askServer('/api/account/app/apple', { method: 'POST', body: { ...proof, nonce, ...(name ? { name } : {}), ...(link ? { link } : {}) } }));
}

/** Null: a sign-in is open already, its own answer counts. */
export async function signIn(provider: ProviderId, link: boolean): Promise<ReturnResult | null> {
  try {
    return provider === 'apple' ? await withApple(link) : await inBrowser(provider, link);
  } catch (error) {
    const { code } = (error ?? {}) as { code?: unknown };
    return code === 'CANCELLED' ? 'abgebrochen' : code === 'BUSY' ? null : 'fehler';
  }
}

/** What a browser learns from the cookie in the answer: this session is over. */
function isOver(path: string, { method = 'GET' }: Question, answer: ServerAnswer): boolean {
  if (answer.kind === 'refused') return answer.status === 401;
  if (answer.kind !== 'ok') return false;
  if (path === '/api/account/logout' || method === 'DELETE') return true;
  return path === '/api/account/me' && method === 'GET' && !(answer.body as { account: unknown }).account;
}

export async function askAccount(path: string, question: Question = {}): Promise<ServerAnswer> {
  const token = await sessionToken().catch(() => null);
  const answer = await askServer(path, question);
  if (token && isOver(path, question, answer)) await dropSession(token).catch(() => undefined);
  return answer;
}
