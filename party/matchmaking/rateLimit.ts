import { sha256Hex } from '../persistence/digest';
import type { SqlStorageLike } from '../persistence/outbox';

const WINDOW = 60_000;
// Lobby polls at 12/min, waiting clients at 20/min. Leave headroom for shared networks.
const MATCH_LIMITS = { all: 90, seats: 30, identities: 6 } as const;
/**
 * Per address and minute: tables with rules of their own; windows of a player (every invented code would wake a table);
 * everything that writes to an account, a list of friends or a party; tickets for the sockets of the iOS app. The app
 * fetches one for every try to connect, with bad reception about twenty a minute, and a round of friends shares one
 * address: this must not eat up what they write.
 */
const BUDGETS = { tables: 30, looks: 90, writes: 120, tickets: 300 } as const;
export type Budget = keyof typeof BUDGETS;
interface Hit { at: number; id?: string }
/** Who asks. Only Cloudflare's own header counts, a client can write all others. */
export const addressOf = (headers: Headers) => headers.get('CF-Connecting-IP')?.trim().toLowerCase() || 'unknown';
const secondsUntil = (at: number, now: number) => Math.max(1, Math.ceil((at - now) / 1000));

/** Synchronous on the single directory. No await between lookup and charge. */
export class MatchRateLimit {
  constructor(private sql: SqlStorageLike) {
    sql.exec('CREATE TABLE IF NOT EXISTS match_budget (k TEXT PRIMARY KEY, expires INTEGER NOT NULL, hits TEXT NOT NULL)');
    sql.exec('CREATE INDEX IF NOT EXISTS match_budget_expiry ON match_budget(expires)');
  }

  sweep(now: number) {
    this.sql.exec('DELETE FROM match_budget WHERE k IN (SELECT k FROM match_budget WHERE expires <= ? LIMIT 256)', now);
  }

  nextExpiry(): number | null {
    return this.sql.exec<{ t: number | null }>('SELECT min(expires) AS t FROM match_budget').toArray()[0].t;
  }

  // Charge all routes BEFORE parsing. Also charge valid seat requests by ID, including retries.
  charge(headers: Headers, now: number, playerId?: string): number {
    const k = sha256Hex((playerId ? 'seat:' : 'api:') + addressOf(headers));
    const hits = this.recent(k, now);
    const id = playerId ? sha256Hex(playerId) : undefined;
    let retryAt = hits.length >= (id ? MATCH_LIMITS.seats : MATCH_LIMITS.all) ? hits[0].at + WINDOW : 0;
    if (id) {
      const latest = new Map(hits.map(h => [h.id, h.at]));
      if (!latest.has(id) && latest.size >= MATCH_LIMITS.identities)
        retryAt = Math.max(retryAt, Math.min(...latest.values()) + WINDOW);
    }
    if (retryAt) return secondsUntil(retryAt, now);
    this.keep(k, [...hits, { at: now, id }], now);
    return 0;
  }

  /** Seconds to wait, 0 while there is some of this budget left. */
  chargeFor(budget: Budget, address: string, now: number): number {
    const k = sha256Hex(`${budget}:${address}`);
    const hits = this.recent(k, now);
    if (hits.length >= BUDGETS[budget]) return secondsUntil(hits[0].at + WINDOW, now);
    this.keep(k, [...hits, { at: now }], now);
    return 0;
  }

  private recent(k: string, now: number): Hit[] {
    const raw = this.sql.exec<{ hits: string }>('SELECT hits FROM match_budget WHERE k = ?', k).toArray()[0];
    return (JSON.parse(raw?.hits ?? '[]') as Hit[]).filter(h => h.at > now - WINDOW);
  }

  private keep(k: string, hits: Hit[], now: number): void {
    this.sql.exec('INSERT OR REPLACE INTO match_budget(k, expires, hits) VALUES (?, ?, ?)', k, now + WINDOW, JSON.stringify(hits));
  }
}
