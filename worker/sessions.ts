/** Sessions of the accounts (a random token in a cookie, its hash in D1), and how somebody a provider knows gets into one. */
import type { D1Like, D1PreparedLike } from '../party/persistence/ingest';
import { type Bytes, randomKey, sha256 } from './encoding';
import type { Identity } from './providers';

export const SESSION_TTL_MS = 180 * 24 * 3600 * 1000;
/** Holds the state of a sign-in at a provider in the browser it began in. */
export const STATE_COOKIE = 'pt_oauth';
export const STATE_TTL_MS = 10 * 60 * 1000;
/** Upper bound of pending sign-ins in D1. Beyond it the oldest makes room, so a flood neither grows the table nor locks anybody out. */
export const MAX_OPEN_STATES = 2000;
const MAX_NAME = 16;

/** One request to the account routes. */
export interface Ctx { db: D1Like; now: number; secure: boolean; origin: string }

export function cleanName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  // Control characters out, whitespace collapsed (same rule as the lobby's cleanPlayerName).
  return raw.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
}

export function cookieName(secure: boolean, base = 'pt_session'): string {
  // __Host- needs Secure; plain http (wrangler dev on localhost) uses the bare name.
  return secure ? `__Host-${base}` : base;
}

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('Cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim() || null;
  }
  return null;
}

export function cookie(base: string, value: string | null, secure: boolean, maxAgeMs: number): string {
  const attrs = `Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
  return value ? `${cookieName(secure, base)}=${value}; ${attrs}; Max-Age=${Math.floor(maxAgeMs / 1000)}`
    : `${cookieName(secure, base)}=; ${attrs}; Max-Age=0`;
}

interface Session { id: string; hash: Bytes; token: string }

/** The account whose session this is, unless it was revoked or ran out. */
export async function accountOf(db: D1Like, hash: Bytes, now: number): Promise<string | null> {
  const row = await db.prepare(`SELECT s.player_id AS id FROM sessions s JOIN accounts a ON a.player_id = s.player_id
    WHERE s.token_hash = ?1 AND s.revoked_ms IS NULL AND s.expires_ms > ?2`).bind(hash, now).first<{ id: string }>();
  return row?.id ?? null;
}

/** The account behind the session cookie, or null. */
export async function sessionAccount(request: Request, secure: boolean, db: D1Like, now: number): Promise<Session | null> {
  const token = readCookie(request, cookieName(secure));
  if (!token || token.length > 64) return null;
  const hash = await sha256(token);
  const id = await accountOf(db, hash, now);
  return id ? { id, hash, token } : null;
}

export async function newSession(db: D1Like, accountId: string, now: number): Promise<{ token: string; hash: Bytes; stmt: D1PreparedLike }> {
  const token = randomKey(32);
  const hash = await sha256(token);
  const stmt = db.prepare('INSERT INTO sessions(token_hash, player_id, issued_ms, expires_ms, revoked_ms) VALUES (?1, ?2, ?3, ?4, NULL)')
    .bind(hash, accountId, now, now + SESSION_TTL_MS);
  return { token, hash, stmt };
}

export type SignInResult = 'neu' | 'angemeldet' | 'verbunden';

/** Whose account this identity opens. Nothing but the provider's own key decides that, never a name or an address. */
export async function holderOf(db: D1Like, provider: string, subject: string): Promise<string | null> {
  const known = await db.prepare('SELECT account_id FROM identities WHERE provider = ?1 AND subject_key = ?2')
    .bind(provider, subject).first<{ account_id: string }>();
  return known?.account_id ?? null;
}

/**
 * The account an identity leads to, and what has to be written for it: signed in again, a new account, or with `linkTo`
 * one more way into that account. 'vergeben': the identity already opens another one.
 */
export async function admission(db: D1Like, now: number, provider: string, identity: Identity, linkTo: string | null):
Promise<{ accountId: string; result: SignInResult; stmts: D1PreparedLike[] } | 'vergeben'> {
  const known = await holderOf(db, provider, identity.subject);
  const addTo = (accountId: string) => db.prepare('INSERT INTO identities(provider, subject_key, account_id, verified_ms) VALUES (?1, ?2, ?3, ?4)')
    .bind(provider, identity.subject, accountId, now);
  if (linkTo) {
    if (known && known !== linkTo) return 'vergeben';
    return { accountId: linkTo, result: 'verbunden', stmts: known ? [] : [addTo(linkTo)] };
  }
  if (known) {
    return { accountId: known, result: 'angemeldet', stmts: [
      db.prepare('UPDATE identities SET verified_ms = ?3 WHERE provider = ?1 AND subject_key = ?2').bind(provider, identity.subject, now),
    ] };
  }
  const accountId = `acc_${randomKey()}`;
  const name = cleanName(identity.name) || 'Spieler';
  return { accountId, result: 'neu', stmts: [
    db.prepare(`INSERT INTO players(id, kind, guest_id, display_name, name_key, created_ms, archived_ms)
      VALUES (?1, 'human', NULL, ?2, ?3, ?4, NULL)`).bind(accountId, name, `acct:${accountId}`, now),
    db.prepare(`INSERT INTO accounts(player_id, kind, linked_ms) VALUES (?1, 'human', ?2)`).bind(accountId, now),
    addTo(accountId),
    db.prepare(`INSERT INTO account_loadouts(account_id, loadout, updated_ms) VALUES (?1, '{}', ?2)`).bind(accountId, now),
  ] };
}
