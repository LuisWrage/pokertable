/**
 * Dynamic matchmaking for public tables (Schritt 2B). Transport-agnostic: clock, RNG and the room port are injected,
 * nothing here sets timers. One instance serializes every seat decision of the whole directory (a single Durable
 * Object in production) through its own promise queue: a Durable Object does not block new requests while it awaits
 * a call to another object, so without the queue two requests could interleave and be handed the same chair.
 *
 * Split of responsibilities:
 *  - The matchmaker DECIDES (which table, which seat, when to fill, open or release). It never seats anybody.
 *  - The room EXECUTES through `RoomPort` (hold a seat, add or release a simulated opponent) and stays the
 *    authority for its chairs: a hold that the room refuses is simply not handed out.
 *  - Rooms report their real occupancy back (`report`); the directory trusts the latest report plus its own
 *    unconfirmed holds.
 *
 * Pools: 'ranked' is human-only (no simulated opponents ever), 'practice' mixes humans and simulated opponents.
 * Background simulation lives in party/simulation and never appears here. Private invite rooms are not listed.
 */
import { balancing } from '../config/balancing.config';
import type { TierId } from '../../src/competitive/tiers';

export type Pool = 'practice' | 'ranked';
export interface Bracket { pool: Pool; tierId: TierId }
export type Preference = 'existing' | 'fresh';

export interface MatchConfig {
  seats: number;
  /** Occupied chairs the system fills a practice table to (one stays free for a person joining at once). */
  target: number;
  /** A practice table at or below this many players gets simulated opponents. */
  refillAtMost: number;
  fillCount: readonly [number, number];
  fillSeconds: readonly [number, number];
  ratingRadius: number;
  /** Bracket occupancy (percent) from which one spare table is opened. */
  openAtPct: number;
  holdMs: number;
  /** Rough length of one hand, only for the honest wait estimate when a seat must be freed first. */
  handEstimateMs: number;
  firstArrivalSeconds: readonly [number, number];
  secondArrivalSeconds: readonly [number, number];
}

export const DEFAULT_MATCH_CONFIG: MatchConfig = {
  seats: balancing.publicTable.seats,
  target: balancing.publicTable.target,
  refillAtMost: balancing.publicTable.refillAtMost,
  fillCount: balancing.publicTable.fillCount,
  fillSeconds: balancing.publicTable.fillSeconds,
  ratingRadius: balancing.publicTable.eloRadius,
  openAtPct: balancing.publicTable.openAtPct,
  holdMs: 30_000,
  handEstimateMs: 45_000,
  firstArrivalSeconds: balancing.publicTable.fresh.secondAtSeconds,
  secondArrivalSeconds: balancing.publicTable.fresh.thirdAtSeconds,
};

/** What a room reports about itself. Counts exclude matchmaker holds that are not seated yet. */
export interface RoomReport {
  humans: number;
  sims: number;
  /** Ratings of the seated humans (practice: profile RP or rating; used for the table average). */
  humanRatings: number[];
  handRunning: boolean;
  /** Epoch ms when the running hand is expected to end, if the room knows. */
  handEndsAt?: number | null;
}

export interface RoomPort {
  /** Ask the room to hold `seatIndex` for this reservation until `expiresAt`. False: the room refused. */
  hold(roomCode: string, h: { reservationId: string; playerId: string; seatIndex: number; expiresAt: number }): Promise<boolean>;
  release(roomCode: string, reservationId: string): Promise<void>;
  /** Add simulated opponents with a rating near `rating` (practice pool only). Returns seats actually filled. */
  fill(roomCode: string, count: number, rating: number): Promise<number>;
  /** Let one simulated opponent leave after its current hand. Returns the seat that will become free, or -1. */
  releaseSim(roomCode: string): Promise<number>;
  /** Free chairs right now, in seat order (excluding chairs held for others). */
  freeSeats(roomCode: string): Promise<number[]>;
}

interface Hold { reservationId: string; playerId: string; rating: number; seatIndex: number; expiresAt: number; fresh: boolean }

interface TableEntry {
  roomCode: string;
  bracket: Bracket;
  openedAt: number;
  report: RoomReport;
  holds: Map<string, Hold>;
  /** Simulated opponents are due at this time (one pending fill per table, never parallel timers). */
  fillDueAt: number | null;
  /** A person waits for a chair that a simulated opponent frees after its hand. */
  releaseRequested: boolean;
  /** The pending fill is one of the two opening arrivals of a fresh table (exactly one opponent). */
  freshFill: boolean;
}

export interface Waiter { playerId: string; rating: number; bracket: Bracket; since: number; roomCode: string; seenAt: number }

/** A waiting person asks again every 3 s; after this long without a sign (tab closed) the place in line is dropped. */
export const WAITER_TTL_MS = 15_000;

export type MatchResult =
  | { status: 'reserved'; reservationId: string; roomCode: string; seatIndex: number; expiresAt: number; waitMs: number; fresh: boolean }
  | { status: 'waiting'; roomCode: string; waitMs: number | null; reason: 'seat_after_hand' }
  | { status: 'rejected'; reason: 'invalid' };

export interface TableListing {
  roomCode: string;
  freeSeats: number;
  players: number;
  humans: number;
  avgRating: number | null;
  /** Honest wait for a chair at this table: 0 = now, a number = estimate, null = unknown. */
  waitMs: number | null;
}

export interface BracketListing {
  tables: TableListing[];
  freeSeats: number;
  /** Wait for "An bestehenden Tisch setzen". */
  existingWaitMs: number | null;
  /** Wait for "Frischen Tisch suchen" until the first opponent sits down (ranked: null = depends on people). */
  freshWaitMs: number | null;
  occupancyPct: number;
}

const key = (b: Bracket) => `${b.pool}:${b.tierId}`;

export class Matchmaker {
  private readonly tables = new Map<string, TableEntry>();
  private readonly byPlayer = new Map<string, { roomCode: string; reservationId: string }>();
  private readonly waiters = new Map<string, Waiter>();
  /** Brackets with a spare table opened but not yet reported by its room (prevents double openings). */
  private readonly opening = new Map<string, string>();
  private seq = 0;
  private queue: Promise<unknown> = Promise.resolve();

  /** Every public method runs strictly one after another. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  constructor(
    private readonly port: RoomPort,
    private readonly now: () => number,
    private readonly rng: () => number,
    private readonly newRoomCode: (b: Bracket) => string,
    private readonly cfg: MatchConfig = DEFAULT_MATCH_CONFIG,
  ) {}

  /* ----------------------------------------- queries ----------------------------------------- */

  list(bracket: Bracket): Promise<BracketListing> {
    return this.serial(async () => {
    await this.expire();
    const tables = this.inBracket(bracket).map((t) => this.listing(t));
    // "An bestehenden Tisch setzen" only counts tables where somebody already plays; an empty spare table is "frisch".
    const live = tables.filter((t) => t.players > 0 || t.freeSeats < this.cfg.seats);
    const freeSeats = live.reduce((n, t) => n + t.freeSeats, 0);
    const open = live.filter((t) => t.freeSeats > 0).map((t) => t.waitMs ?? Infinity);
    const releasable = bracket.pool === 'practice' && live.some((t) => t.players - t.humans > 0);
    let existingWaitMs: number | null;
    if (open.length) existingWaitMs = Math.min(...open) === Infinity ? null : Math.min(...open);
    else if (releasable) existingWaitMs = this.cfg.handEstimateMs;
    else existingWaitMs = bracket.pool === 'practice' ? this.freshWait(bracket) : null;
    return { tables, freeSeats, existingWaitMs, freshWaitMs: this.freshWait(bracket), occupancyPct: this.occupancy(bracket) };
    });
  }

  reservationOf(playerId: string): Promise<{ roomCode: string; reservationId: string } | null> {
    return this.serial(async () => {
      await this.expire();
      return this.byPlayer.get(playerId) ?? null;
    });
  }

  waiting(): Waiter[] {
    return [...this.waiters.values()];
  }

  /* ----------------------------------------- commands ---------------------------------------- */

  /**
   * One seat for one person. Idempotent per player: repeated clicks or a second tab get the same hold back while it
   * is valid. The default looks for an existing table; "fresh" opens a new one (or joins a fresh table of the
   * bracket that nobody has joined yet, so a burst of clicks never opens several).
   */
  request(r: { playerId: string; bracket: Bracket; rating: number; preference: Preference }): Promise<MatchResult> {
    return this.serial(() => this.doRequest(r));
  }

  private async doRequest(r: { playerId: string; bracket: Bracket; rating: number; preference: Preference }): Promise<MatchResult> {
    if (!r.playerId || !Number.isFinite(r.rating)) return { status: 'rejected', reason: 'invalid' };
    await this.expire();
    const mine = this.byPlayer.get(r.playerId);
    if (mine) {
      const t = this.tables.get(mine.roomCode);
      const h = t?.holds.get(mine.reservationId);
      if (t && h) return this.reserved(t, h);
    }
    const waiting = this.waiters.get(r.playerId);
    if (waiting && waiting.bracket.pool === r.bracket.pool && waiting.bracket.tierId === r.bracket.tierId) {
      waiting.seenAt = this.now();
      const t = this.tables.get(waiting.roomCode);
      if (t) {
        const res = await this.tryHold(t, r.playerId, r.rating);
        if (res) return res;
        return { status: 'waiting', roomCode: t.roomCode, waitMs: this.releaseWait(t), reason: 'seat_after_hand' };
      }
    }

    if (r.preference === 'existing') {
      // "An bestehenden Tisch setzen": a table where somebody already plays (or is about to).
      for (const t of this.ranked(r.bracket, r.rating)) {
        if (this.players(t) === 0) continue;
        const res = await this.tryHold(t, r.playerId, r.rating);
        if (res) return res;
      }
      // Everything full: free exactly one chair of a simulated opponent after its hand (practice only).
      if (r.bracket.pool === 'practice') {
        const full = this.ranked(r.bracket, r.rating).find((t) => t.report.sims > 0);
        if (full) {
          if (!full.releaseRequested) {
            const seat = await this.port.releaseSim(full.roomCode);
            full.releaseRequested = seat >= 0;
          }
          if (full.releaseRequested) {
            this.waiters.set(r.playerId, { playerId: r.playerId, rating: r.rating, bracket: r.bracket, since: this.now(), roomCode: full.roomCode, seenAt: this.now() });
            return { status: 'waiting', roomCode: full.roomCode, waitMs: this.releaseWait(full), reason: 'seat_after_hand' };
          }
        }
      }
    }
    // Fresh table (explicit choice, or nothing to join).
    let reuse: TableEntry | undefined;
    for (const t of this.inBracket(r.bracket)) if (await this.isFreshAndEmpty(t)) { reuse = t; break; }
    const t = reuse ?? this.open(r.bracket);
    if (reuse) this.opening.delete(key(r.bracket));
    return (await this.tryHold(t, r.playerId, r.rating, true)) ?? { status: 'rejected', reason: 'invalid' };
  }

  cancel(playerId: string): Promise<void> {
    return this.serial(async () => {
      this.waiters.delete(playerId);
      const mine = this.byPlayer.get(playerId);
      if (!mine) return;
      this.byPlayer.delete(playerId);
      const t = this.tables.get(mine.roomCode);
      if (t?.holds.delete(mine.reservationId)) await this.port.release(t.roomCode, mine.reservationId);
    });
  }

  /** The room seated the person of this reservation. */
  confirm(roomCode: string, reservationId: string): Promise<boolean> {
    return this.serial(async () => {
    const t = this.tables.get(roomCode);
    const h = t?.holds.get(reservationId);
    if (!t || !h) return false;
    t.holds.delete(reservationId);
    this.byPlayer.delete(h.playerId);
    this.waiters.delete(h.playerId);
    t.report = { ...t.report, humans: t.report.humans + 1, humanRatings: [...t.report.humanRatings, h.rating] };
    this.planFill(t);
    await this.maybeOpenSpare(t.bracket);
    return true;
    });
  }

  /** Latest occupancy from a room. A room that reports zero people and holds nothing is closed for the directory. */
  report(roomCode: string, rep: RoomReport, bracket?: Bracket): Promise<void> {
    return this.serial(async () => {
    let t = this.tables.get(roomCode);
    // After a restart the directory is empty: rooms that still have people re-register with their report.
    if (!t && bracket && rep.humans > 0) {
      t = this.open(bracket, roomCode);
      t.openedAt = this.now() - 60_000;
    }
    if (!t) return;
    t.report = { ...rep, humanRatings: [...rep.humanRatings] };
    this.opening.forEach((code, k) => { if (code === roomCode) this.opening.delete(k); });
    if (rep.humans === 0 && t.holds.size === 0 && this.now() - t.openedAt > this.cfg.holdMs) {
      this.tables.delete(roomCode);
      return;
    }
    if (t.releaseRequested && !rep.handRunning) t.releaseRequested = false;
    this.planFill(t);
    await this.maybeOpenSpare(t.bracket);
    await this.serveWaiters(t);
    });
  }

  /** Advance time: expire holds, run due fills, seat waiters. Call from the Durable Object alarm. */
  tick(): Promise<void> {
    return this.serial(async () => {
    await this.expire();
    const now = this.now();
    for (const t of this.tables.values()) {
      if (t.fillDueAt !== null && now >= t.fillDueAt) {
        t.fillDueAt = null;
        const players = t.report.humans + t.report.sims;
        // A person may have arrived while the fill was pending: only fill what is still missing.
        if (t.bracket.pool === 'practice' && t.report.humans > 0 && players <= this.cfg.refillAtMost) {
          const count = t.freshFill ? 1 : between(this.cfg.fillCount, this.rng);
          const want = Math.min(this.cfg.target - players - t.holds.size, count);
          if (want > 0) {
            const added = await this.port.fill(t.roomCode, want, this.avg(t) ?? 1200);
            t.report = { ...t.report, sims: t.report.sims + added };
          }
          this.planFill(t);
        }
      }
      await this.serveWaiters(t);
    }
    });
  }

  /** Earliest time `tick` has something to do (for the alarm), or null. */
  nextDueAt(): number | null {
    let due: number | null = null;
    for (const t of this.tables.values()) {
      for (const h of t.holds.values()) due = due === null ? h.expiresAt : Math.min(due, h.expiresAt);
      if (t.fillDueAt !== null) due = due === null ? t.fillDueAt : Math.min(due, t.fillDueAt);
    }
    return due;
  }

  /* ----------------------------------------- internals --------------------------------------- */

  private inBracket(b: Bracket): TableEntry[] {
    return [...this.tables.values()].filter((t) => t.bracket.pool === b.pool && t.bracket.tierId === b.tierId);
  }

  private players(t: TableEntry): number {
    return t.report.humans + t.report.sims + t.holds.size;
  }

  private avg(t: TableEntry): number | null {
    const r = [...t.report.humanRatings, ...[...t.holds.values()].map((h) => h.rating)];
    return r.length ? r.reduce((a, b) => a + b, 0) / r.length : null;
  }

  /** Candidate order: tables within the rating radius first, then more people, then older tables. */
  private ranked(b: Bracket, rating: number): TableEntry[] {
    const dist = (t: TableEntry) => {
      const a = this.avg(t);
      return a === null ? 0 : Math.abs(a - rating);
    };
    return this.inBracket(b).sort((x, y) => {
      const inX = dist(x) <= this.cfg.ratingRadius ? 0 : 1;
      const inY = dist(y) <= this.cfg.ratingRadius ? 0 : 1;
      return inX - inY || y.report.humans - x.report.humans || dist(x) - dist(y) || x.openedAt - y.openedAt;
    });
  }

  private async freeSeatsOf(t: TableEntry): Promise<number[]> {
    if (this.players(t) >= this.cfg.seats) return [];
    const held = new Set([...t.holds.values()].map((h) => h.seatIndex));
    return (await this.port.freeSeats(t.roomCode)).filter((i) => !held.has(i));
  }

  /** Holds the first chair the room accepts (it may have been taken meanwhile). Null: nothing free here. */
  private async tryHold(t: TableEntry, playerId: string, rating: number, fresh = false): Promise<MatchResult | null> {
    for (const seatIndex of await this.freeSeatsOf(t)) {
      const reservationId = `mm-${(++this.seq).toString(36)}-${Math.floor(this.rng() * 36 ** 6).toString(36)}`;
      const expiresAt = this.now() + this.cfg.holdMs;
      if (!(await this.port.hold(t.roomCode, { reservationId, playerId, seatIndex, expiresAt }))) continue;
      const h: Hold = { reservationId, playerId, rating, seatIndex, expiresAt, fresh };
      t.holds.set(reservationId, h);
      this.byPlayer.set(playerId, { roomCode: t.roomCode, reservationId });
      this.waiters.delete(playerId);
      return this.reserved(t, h);
    }
    return null;
  }

  private reserved(t: TableEntry, h: Hold): MatchResult {
    return { status: 'reserved', reservationId: h.reservationId, roomCode: t.roomCode, seatIndex: h.seatIndex,
      expiresAt: h.expiresAt, waitMs: 0, fresh: h.fresh };
  }

  private open(bracket: Bracket, roomCode = this.newRoomCode(bracket)): TableEntry {
    const t: TableEntry = { roomCode, bracket, openedAt: this.now(), holds: new Map(), fillDueAt: null, releaseRequested: false, freshFill: false,
      report: { humans: 0, sims: 0, humanRatings: [], handRunning: false } };
    this.tables.set(roomCode, t);
    return t;
  }

  private async isFreshAndEmpty(t: TableEntry): Promise<boolean> {
    return t.report.humans === 0 && t.holds.size === 0 && (await this.freeSeatsOf(t)).length > 0;
  }

  /** Practice: one or two opponents near the table average after 8–20 s once the table is at or below 3 players. */
  private planFill(t: TableEntry): void {
    if (t.bracket.pool !== 'practice' || t.fillDueAt !== null || t.report.humans === 0) return;
    if (t.report.humans + t.report.sims > this.cfg.refillAtMost) return;
    // A fresh table gets its first two opponents on the 2A schedule (4–8 s and 9–15 s after it opened, one each);
    // later refills come 8–20 s after the table dropped to three players or fewer.
    const fresh = t.report.sims < 2 && this.now() - t.openedAt < 60_000;
    const window = t.report.sims === 0 ? this.cfg.firstArrivalSeconds : this.cfg.secondArrivalSeconds;
    t.freshFill = fresh;
    t.fillDueAt = fresh
      ? Math.max(this.now(), t.openedAt + between(window, this.rng) * 1000)
      : this.now() + between(this.cfg.fillSeconds, this.rng) * 1000;
  }

  private occupancy(b: Bracket): number {
    const ts = this.inBracket(b);
    if (!ts.length) return 0;
    const used = ts.reduce((n, t) => n + this.players(t), 0);
    return (100 * used) / (ts.length * this.cfg.seats);
  }

  /** From 85 % bracket occupancy one spare table, never two in parallel. 5/6 alone is 83.33 % and opens nothing. */
  private async maybeOpenSpare(b: Bracket): Promise<void> {
    const k = key(b);
    if (this.opening.has(k)) return;
    for (const t of this.inBracket(b)) if (await this.isFreshAndEmpty(t)) return;
    if (this.occupancy(b) < this.cfg.openAtPct) return;
    this.opening.set(k, this.open(b).roomCode);
  }

  private releaseWait(t: TableEntry): number {
    const ends = t.report.handEndsAt;
    return ends && ends > this.now() ? ends - this.now() : this.cfg.handEstimateMs;
  }

  private freshWait(b: Bracket): number | null {
    // Practice: the first opponent arrives 4–8 s after the table opens (upper bound shown). Ranked depends on people.
    return b.pool === 'practice' ? this.cfg.firstArrivalSeconds[1] * 1000 : null;
  }

  private async serveWaiters(t: TableEntry): Promise<void> {
    for (const w of [...this.waiters.values()]) {
      if (w.roomCode !== t.roomCode) continue;
      if (!(await this.tryHold(t, w.playerId, w.rating))) return;
    }
  }

  private async expire(): Promise<void> {
    const now = this.now();
    for (const w of [...this.waiters.values()]) if (now - w.seenAt >= WAITER_TTL_MS) this.waiters.delete(w.playerId);
    for (const t of this.tables.values()) {
      for (const h of [...t.holds.values()]) {
        // Exactly at expiresAt the hold is gone (a person can lose a seat by letting it run out).
        if (now < h.expiresAt) continue;
        t.holds.delete(h.reservationId);
        if (this.byPlayer.get(h.playerId)?.reservationId === h.reservationId) this.byPlayer.delete(h.playerId);
        await this.port.release(t.roomCode, h.reservationId);
      }
    }
  }

  private listing(t: TableEntry): TableListing {
    const free = Math.max(0, this.cfg.seats - this.players(t));
    const canRelease = t.bracket.pool === 'practice' && t.report.sims > 0;
    return { roomCode: t.roomCode, freeSeats: free, players: t.report.humans + t.report.sims, humans: t.report.humans,
      avgRating: this.avg(t), waitMs: free > 0 ? 0 : canRelease ? this.releaseWait(t) : null };
  }
}

function between([lo, hi]: readonly [number, number], rng: () => number): number {
  return lo + Math.min(hi - lo, Math.floor(rng() * (hi - lo + 1)));
}
