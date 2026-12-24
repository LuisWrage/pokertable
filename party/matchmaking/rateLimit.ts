import { sha256Hex } from '../persistence/digest';
import type { SqlStorageLike } from '../persistence/outbox';

const WINDOW = 60_000;
// Lobby polls at 12/min, waiting clients at 20/min. Leave headroom for shared networks.
export const MATCH_LIMITS = { all: 90, seats: 30, identities: 6, tables: 30, looks: 90 } as const;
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
    return this.sql.exec<{ t: number | null }>('SELECT min(expires) AS t FROM match_budget').toArray()[0]!.t;
  }

  // Charge all routes BEFORE parsing. Also charge valid seat requests by ID, including retries.
  charge(headers: Headers, now: number, playerId?: string): number {
    const k = sha256Hex((playerId ? 'seat:' : 'api:') + addressOf(headers));
    const hits = this.recent(k, now);
    const id = playerId ? sha256Hex(playerId) : undefined;
    let retryAt = hits.length >= (id ? MATCH_LIMITS.seats : MATCH_LIMITS.all) ? hits[0]!.at + WINDOW : 0;
    if (id) {
      const latest = new Map(hits.map(h => [h.id, h.at]));
      if (!latest.has(id) && latest.size >= MATCH_LIMITS.identities)
        retryAt = Math.max(retryAt, Math.min(...latest.values()) + WINDOW);
    }
    if (retryAt) return secondsUntil(retryAt, now);
    this.keep(k, [...hits, { at: now, id }], now);
    return 0;
  }

  /** A table with rules of its own. Seconds to wait, 0 when it may open. */
  chargeTable(address: string, now: number): number {
    return this.chargeOne('table:' + address, MATCH_LIMITS.tables, now);
  }

  /** A player window. Every code somebody invents would wake a table. */
  chargeLook(address: string, now: number): number {
    return this.chargeOne('look:' + address, MATCH_LIMITS.looks, now);
  }

  private chargeOne(what: string, limit: number, now: number): number {
    const k = sha256Hex(what);
    const hits = this.recent(k, now);
    if (hits.length >= limit) return secondsUntil(hits[0]!.at + WINDOW, now);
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
