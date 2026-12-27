/**
 * Tickets of the iOS app. A socket and the page of a provider carry no Authorization header, so the app asks for a ticket
 * and puts that into the address: random, good once and for a short time, for one purpose. D1 keeps its hash only, next to
 * the session it stands for, and with that session it ends.
 */
import type { D1Like } from '../party/persistence/ingest';
import { type Bytes, randomKey, sha256 } from './encoding';
import { accountOf } from './sessions';

/** How long a ticket is good. The system asks the player before it opens the page of a provider, a socket opens at once. */
const GOOD_MS = { socket: 60_000, link: 5 * 60_000 } as const;
type TicketFor = keyof typeof GOOD_MS;
/** Open tickets of one session. The oldest one makes room. */
const MAX_OPEN = 8;

export async function newTicket(db: D1Like, purpose: TicketFor, session: Bytes, now: number): Promise<string> {
  const ticket = randomKey(32);
  await db.batch([
    db.prepare('DELETE FROM app_tickets WHERE expires_ms <= ?1').bind(now),
    db.prepare('INSERT INTO app_tickets(ticket_hash, purpose, session_hash, expires_ms) VALUES (?1, ?2, ?3, ?4)')
      .bind(await sha256(ticket), purpose, session, now + GOOD_MS[purpose]),
    db.prepare(`DELETE FROM app_tickets WHERE session_hash = ?1 AND purpose = ?2 AND ticket_hash NOT IN
      (SELECT ticket_hash FROM app_tickets WHERE session_hash = ?1 AND purpose = ?2 ORDER BY expires_ms DESC, rowid DESC LIMIT ?3)`).bind(session, purpose, MAX_OPEN),
  ]);
  return ticket;
}

/** Uses the ticket up. Null: there is no such ticket, it is too old, or its session has ended. */
export async function redeemTicket(db: D1Like, purpose: TicketFor, ticket: string, now: number): Promise<{ account: string; session: Bytes } | null> {
  if (!/^[\w-]{43}$/.test(ticket)) return null;
  const row = await db.prepare('DELETE FROM app_tickets WHERE ticket_hash = ?1 AND purpose = ?2 RETURNING session_hash, expires_ms')
    .bind(await sha256(ticket), purpose).first<{ session_hash: ArrayLike<number>; expires_ms: number }>();
  if (!row || row.expires_ms <= now) return null;
  const session = Uint8Array.from(row.session_hash);
  const account = await accountOf(db, session, now);
  return account ? { account, session } : null;
}
