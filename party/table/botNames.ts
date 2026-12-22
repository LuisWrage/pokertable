import { isRegularName } from '../botNames';
import { profileName } from '../botProfile';
import type { PokerTable } from '../pokerTable';
import { nameKeyOf, type PlayerMeta } from './model';
import type { RegularNameClient } from './options';

/** Share of new unmarked bots that come from the regular cast; the rest get a fresh generated name. */
const REGULAR_SHARE = 0.9;
const REGULAR_POOL = 2;
const REGULAR_RENEW_MS = 5 * 60_000;
const REGULAR_IDLE_MS = 30_000;

/** Names of the bots at this table: regulars leased from the match directory, otherwise freshly generated ones. */
export class BotNames {
  client: RegularNameClient | null = null;
  /** Regulars leased for this room but not seated yet. */
  private pool: string[] = [];
  private fetching: Promise<void> | null = null;
  private renewTimer: ReturnType<typeof setInterval> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly table: PokerTable) {}

  pick(): string {
    const used = this.usedKeys();
    if (this.client && this.usesRegulars() && this.pool.length && this.table.botRng() < REGULAR_SHARE) {
      while (this.pool.length) {
        const name = this.pool.shift()!;
        if (!used.has(nameKeyOf(name))) {
          void this.topUp();
          return name;
        }
        this.client.release([name]);
      }
    }
    if (this.client) void this.topUp();
    return profileName(used, nameKeyOf, this.table.botRng);
  }

  /** The last viewer left: give the regulars back soon, so they can sit at a table someone is watching. */
  scheduleIdleCheck(): void {
    if (this.idleTimer) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      void this.renew();
    }, REGULAR_IDLE_MS);
  }

  /** Only unmarked bots (public tables, competitive practice) represent players; explicit BOT seats stay generated. */
  private usesRegulars(): boolean {
    return this.table.isPublic() || (this.table.isCompetitive() && this.table.matchmaking.ledgerPool() !== 'ranked');
  }

  /**
   * Worker: connect the lease client. Call `prepareRegulars` before a connection is accepted so the first bots a
   * person sees can already be regulars. A CLUB room learns only from its setup whether it is public, so it keeps
   * the client and leaves it unused while private.
   */
  attach(client: RegularNameClient): void {
    if (this.client || (this.table.isCompetitive() && !this.usesRegulars())) return;
    this.client = client;
  }

  /** TEST/DEBUG ONLY — regulars leased but not seated yet. */
  pooled(): string[] {
    return [...this.pool];
  }

  private seatedRegulars(): PlayerMeta[] {
    return [...this.table.players.values()].filter(m => m.isBot && m.seatIndex !== null && isRegularName(m.name));
  }

  usedKeys(): Set<string> {
    const used = new Set<string>();
    for (const m of this.table.players.values()) used.add(nameKeyOf(m.name));
    // Names still standing in the ledger (departed rows) stay reserved too: one name = one ledger row.
    for (const d of this.table.seating.departed.values()) used.add(d.nameKey);
    return used;
  }

  /**
   * Renews the names of seated regulars and tops up the pool. A seated regular whose lease went to another room
   * (this room was idle) leaves: at once when it holds no cards, else after its hand.
   */
  async prepare(): Promise<void> {
    const client = this.client;
    if (!client || !this.usesRegulars()) return;
    if (!this.renewTimer) this.renewTimer = setInterval(() => void this.renew(), REGULAR_RENEW_MS);
    await this.renew(true);
    await this.topUp();
  }

  private async renew(force = false): Promise<void> {
    const client = this.client;
    if (!client || !this.usesRegulars()) return;
    const seated = this.seatedRegulars();
    if (!force && !this.table.hasAudience() && !this.table.humanSeatedCount()) {
      // Nobody watches: give the names back so they can play elsewhere. prepareRegulars renews on the next visit.
      client.release([...this.pool, ...seated.map(m => m.name)]);
      this.pool = [];
      if (this.renewTimer) clearInterval(this.renewTimer);
      this.renewTimer = null;
      return;
    }
    const names = [...this.pool, ...seated.map(m => m.name)];
    if (!names.length) return;
    let kept: string[];
    try { kept = await client.renew(names); } catch { return; } // directory unreachable: keep going, retry later
    const keep = new Set(kept.map(n => n.toLowerCase()));
    this.pool = this.pool.filter(n => keep.has(n.toLowerCase()));
    await this.table.enqueue(() => {
      let changed = false;
      for (const meta of this.seatedRegulars()) {
        if (keep.has(meta.name.toLowerCase()) || meta.leavePending) continue;
        const seat = this.table.seatOf(meta);
        if (seat && this.table.hand && this.table.isParticipant(seat)) {
          meta.leavePending = true;
          meta.sitOutRequested = true;
        } else {
          this.table.bots.remove(meta);
          changed = true;
        }
      }
      if (changed) this.table.view.broadcast();
    });
  }

  private topUp(): Promise<void> {
    const client = this.client;
    if (!client || !this.usesRegulars()) return Promise.resolve();
    if (this.fetching) return this.fetching;
    const want = REGULAR_POOL - this.pool.length;
    if (want <= 0) return Promise.resolve();
    const exclude = [...this.usedKeys(), ...this.pool.map(n => n.toLowerCase())];
    this.fetching = client.lease(want, exclude)
      .then(names => {
        const used = this.usedKeys();
        const back: string[] = [];
        for (const n of names) (used.has(nameKeyOf(n)) || this.pool.includes(n) ? back : this.pool).push(n);
        if (back.length) client.release(back);
      })
      .catch(() => { /* directory unreachable: generated names only until the next try */ })
      .finally(() => { this.fetching = null; });
    return this.fetching;
  }

  release(name: string): void {
    if (this.client && isRegularName(name)) this.client.release([name]);
  }

  dispose(): void {
    if (this.renewTimer) clearInterval(this.renewTimer);
    this.renewTimer = null;
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }
}
