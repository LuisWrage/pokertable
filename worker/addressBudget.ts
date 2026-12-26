/**
 * How much one address may do in a minute besides the matchmaking (which counts for itself). The budget lives in the
 * MatchDirectory; one that does not answer keeps nobody from playing.
 */
import { json } from '../party/http';
import { addressOf, type Budget } from '../party/matchmaking/rateLimit';
import { logFailure } from './logFailure';
import type { MatchEnv } from './matchDirectory';

/** The refusal (429) when the budget is used up, null while there is some left. */
export async function overBudget(request: Request, env: MatchEnv, budget: Budget): Promise<Response | null> {
  if (!env.MatchDirectory) return null;
  try {
    const wait = await env.MatchDirectory.get(env.MatchDirectory.idFromName('global')).charge(budget, addressOf(request.headers));
    return wait ? json({ error: 'RATE_LIMITED' }, 429, { 'Retry-After': String(wait) }) : null;
  } catch (err) {
    logFailure('budget_failed', err, { budget });
    return null;
  }
}

/** Everything that writes to the database or opens a lasting connection, a sign-in included. */
export function isWrite(request: Request, url: URL): boolean {
  if (!/^\/api\/(account\/|social\/|chips\/|hands\/|evenings|push$)/.test(url.pathname)) return false;
  return request.method !== 'GET' || url.pathname === '/api/social/live' || url.pathname.startsWith('/api/account/oauth/');
}
