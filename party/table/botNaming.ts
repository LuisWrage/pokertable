import { profileName } from '../botProfile';
import { nameKeyOf, type PlayerMeta } from './model';
import type { RegularNameClient } from './options';
import type { Table } from './table';

/** Share of new bots at public tables that come from the regular cast; the rest get a fresh generated name. */
const REGULAR_SHARE = 0.9;
const REGULAR_POOL = 2;
const REGULAR_RENEW_MS = 5 * 60_000;
const REGULAR_IDLE_MS = 30_000;

/**
 * Names of the bots at this table: regulars leased from the match directory, otherwise freshly generated ones. A bot
 * holds its name there while it sits here, so the same person is nowhere else.
 */
export class BotNames {
  client: RegularNameClient | null = null;
  /** Regulars leased for this room but not seated yet. */
  private pool: string[] = [];
  /** Regulars somebody comes to watch: they take the next chairs. */
  private awaited: string[] = [];
  private fetching: Promise<void> | null = null;
  private renewTimer: ReturnType<typeof setInterval> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly table: Table) {}

  pick(): string {
    const used = this.usedKeys();
    for (let name = this.awaited.shift(); name; name = this.awaited.shift()) {
      if (!used.has(nameKeyOf(name))) return name;
      this.release(name);
    }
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
    const name = profileName(used, nameKeyOf, this.table.botRng);
    if (this.client) {
      void this.topUp();
      void this.client.renew([name]).catch(() => { /* directory unreachable: the next renewal holds it */ });
    }
    return name;
  }

  /** Somebody comes to watch this regular, who sits down as soon as there is a chair. */
  expect(name: string): void {
    if (!this.has(name)) this.awaited.push(name);
  }

  /** Sits here or is about to. A name that is only kept in reserve is given up: the regular may play elsewhere. */
  has(name: string): boolean {
    const isMeant = (n: string) => nameKeyOf(n) === nameKeyOf(name);
    if (this.awaited.some(isMeant) || this.seated().some((m) => !m.leavePending && isMeant(m.name))) return true;
    this.pool = this.pool.filter((n) => !isMeant(n));
    return false;
  }

  /** The last viewer left: give the regulars back soon, so they can sit at a table someone is watching. */
  scheduleIdleCheck(): void {
    if (this.idleTimer) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      void this.renew();
    }, REGULAR_IDLE_MS);
  }

  /** The regular cast plays at public tables and in Competitive practice, never at a private table. */
  private usesRegulars(): boolean {
    return this.table.isPublic() || (this.table.isCompetitive() && this.table.matchmaking.ledgerPool() !== 'ranked');
  }

  /**
   * Worker: connect the lease client. Call `prepareRegulars` before a connection is accepted so the first bots a
   * person sees can already be regulars. A CLUB room learns only from its setup whether it is public, so it keeps
   * the client; while private it holds the names of friends somebody brings along and leases none.
   */
  attach(client: RegularNameClient): void {
    if (this.client || (this.table.isCompetitive() && !this.usesRegulars())) return;
    this.client = client;
  }

  /** TEST/DEBUG ONLY — regulars leased but not seated yet. */
  pooled(): string[] {
    return [...this.pool];
  }

  private seated(): PlayerMeta[] {
    return [...this.table.players.values()].filter((m) => m.isBot && m.seatIndex !== null);
  }

  private held(): string[] {
    return [...this.pool, ...this.awaited, ...this.table.companions.awaited(), ...this.seated().map((m) => m.name)];
  }

  usedKeys(): Set<string> {
    const used = new Set<string>();
    for (const m of this.table.players.values()) used.add(nameKeyOf(m.name));
    for (const name of this.table.companions.awaited()) used.add(nameKeyOf(name));
    // Names still standing in the ledger (departed rows) stay reserved too: one name = one ledger row.
    for (const d of this.table.seating.departed.values()) used.add(d.nameKey);
    return used;
  }

  /**
   * Renews the names of whoever sits here and tops up the pool. Somebody whose lease went to another room
   * (this room was idle) leaves: at once when they hold no cards, else after their hand.
   */
  async prepare(): Promise<void> {
    if (!this.client || (!this.usesRegulars() && !this.held().length)) return;
    await this.hold();
    await this.topUp();
  }

  /** From now on this room keeps the names it has. */
  async hold(): Promise<void> {
    if (!this.client) return;
    if (!this.renewTimer) this.renewTimer = setInterval(() => void this.renew(), REGULAR_RENEW_MS);
    await this.renew(true);
  }

  private async renew(force = false): Promise<void> {
    const client = this.client;
    const names = this.held();
    if (!client || !names.length) return;
    if (!force && !this.table.hasAudience() && !this.table.humanSeatedCount()) {
      // Nobody watches: give the names back so they can play elsewhere. prepareRegulars renews on the next visit.
      client.release(names);
      this.pool = [];
      this.awaited = [];
      if (this.renewTimer) clearInterval(this.renewTimer);
      this.renewTimer = null;
      return;
    }
    let kept: string[];
    try { kept = await client.renew(names); } catch { return; } // directory unreachable: keep going, retry later
    const keep = new Set(kept.map(n => n.toLowerCase()));
    const lost = new Set(names.map(n => n.toLowerCase()).filter(n => !keep.has(n)));
    this.pool = this.pool.filter(n => !lost.has(n.toLowerCase()));
    this.awaited = this.awaited.filter(n => !lost.has(n.toLowerCase()));
    for (const name of this.table.companions.awaited()) if (lost.has(name.toLowerCase())) this.table.companions.forget(name);
    await this.table.enqueue(() => {
      let changed = false;
      for (const meta of this.seated()) {
        if (!lost.has(meta.name.toLowerCase()) || meta.leavePending) continue;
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
    this.client?.release([name]);
  }

  dispose(): void {
    if (this.renewTimer) clearInterval(this.renewTimer);
    this.renewTimer = null;
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }
}
