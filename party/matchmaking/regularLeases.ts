/**
 * Regular bot names are leased to one room at a time (luis, 2026-12-18: a recurring "player" must never sit at two
 * tables at once). The MatchDirectory holds one instance and persists its snapshot; rooms lease, renew while the
 * name is in use, and release when the bot leaves. A lease that is not renewed expires, so a room that vanished
 * (eviction, deploy) frees its names on its own.
 */
export interface Lease { room: string; until: number }
export type LeaseSnapshot = Record<string, Lease>;

/** Rooms renew every 5 minutes; a room that vanished frees its names after at most this long. */
export const LEASE_TTL_MS = 12 * 60_000;

export class RegularLeases {
  private readonly leases = new Map<string, Lease>();
  private readonly byKey: Map<string, string>;

  constructor(roster: readonly string[], snapshot: LeaseSnapshot = {}, private readonly ttlMs = LEASE_TTL_MS) {
    this.byKey = new Map(roster.map(n => [n.toLowerCase(), n]));
    for (const [key, lease] of Object.entries(snapshot)) if (this.byKey.has(key)) this.leases.set(key, lease);
  }

  private prune(now: number) {
    for (const [key, l] of this.leases) if (l.until <= now) this.leases.delete(key);
  }

  /** Up to `count` free regulars for `room`, never one whose key is in `exclude` (names already used there). */
  lease(room: string, count: number, exclude: readonly string[], now: number, rng: () => number): string[] {
    this.prune(now);
    const skip = new Set(exclude.map(k => k.toLowerCase()));
    const free = [...this.byKey.keys()].filter(k => !this.leases.has(k) && !skip.has(k));
    const out: string[] = [];
    while (out.length < Math.max(0, Math.min(count, 6)) && free.length) {
      const [key] = free.splice(Math.floor(rng() * free.length), 1);
      this.leases.set(key!, { room, until: now + this.ttlMs });
      out.push(this.byKey.get(key!)!);
    }
    return out;
  }

  /** Extends the room's leases. Returns the names the room may keep; a name held by another room is refused. */
  renew(room: string, names: readonly string[], now: number): string[] {
    this.prune(now);
    const kept: string[] = [];
    for (const name of names) {
      const key = name.toLowerCase();
      if (!this.byKey.has(key)) continue;
      const l = this.leases.get(key);
      if (l && l.room !== room) continue;
      this.leases.set(key, { room, until: now + this.ttlMs });
      kept.push(name);
    }
    return kept;
  }

  release(room: string, names: readonly string[]): void {
    for (const name of names) {
      const key = name.toLowerCase();
      if (this.leases.get(key)?.room === room) this.leases.delete(key);
    }
  }

  holder(name: string, now: number): string | null {
    const l = this.leases.get(name.toLowerCase());
    return l && l.until > now ? l.room : null;
  }

  snapshot(): LeaseSnapshot {
    return Object.fromEntries(this.leases);
  }
}
