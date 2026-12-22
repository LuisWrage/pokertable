import { balancing } from '../config/balancing.config';
import type { RoomReport } from '../matchmaking/matchmaker';
import type { PokerTable } from '../pokerTable';
import type { MatchListener } from './options';

/** Matchmaker report: re-send a confirmed, unchanged state after this long. */
const MATCH_REPORT_REFRESH_MS = 60_000;
const MATCH_REPORT_RETRY_CAP_MS = 30_000;

/** The table's side of the matchmaker (party/matchmaking): held chairs, fills on request, occupancy reports. */
export class Matchmaking {
  listener: MatchListener | null = null;
  /** Chairs the matchmaker holds for a person on the way in (seatIndex -> hold). Expire on their own clock. */
  readonly holds = new Map<number, { reservationId: string; playerId: string; expiresAt: number }>();
  /** Fingerprint of the last report the directory CONFIRMED ('' = none or the last one failed). */
  private lastReport = '';
  private lastReportAt = 0;
  private inflight: string | null = null;
  private failures = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly table: PokerTable) {}

  /** The pool written into every settlement: the code's pool if it has one, never a later RPC's guess. */
  ledgerPool(): 'practice' | 'ranked' {
    return this.table.codePool ?? this.listener?.pool ?? 'practice';
  }

  dispose(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  /** The directory adopts this room (first hold). From then on it owns arrivals; the table's own timer stops. */
  attach(listener: MatchListener): void {
    if (this.listener) return;
    if (this.table.codePool && listener.pool !== this.table.codePool) {
      this.table.logger.error(`[${this.table.roomCode}] matchmaker pool ${listener.pool} contradicts code pool ${this.table.codePool}`);
      return;
    }
    this.listener = listener;
    this.table.arrivals.cancel();
  }

  isHeld(seatIndex: number): boolean {
    const h = this.holds.get(seatIndex);
    if (h && this.table.now() >= h.expiresAt) this.holds.delete(seatIndex);
    return this.holds.has(seatIndex);
  }

  private chairFree(i: number): boolean {
    // A halted table (settlementError) deals no more hands: the matchmaker must not seat anybody here.
    if (this.table.state.settlementError) return false;
    return !this.table.state.seats[i] && !this.table.chairs.claimed.has(i) && !this.table.chairs.promised.has(i) && !this.isHeld(i);
  }

  /** Matchmaker: hold a free chair. Refused when anybody sits there or another hold is still valid. */
  hold(h: { reservationId: string; playerId: string; seatIndex: number; expiresAt: number }): boolean {
    if (!Number.isInteger(h.seatIndex) || h.seatIndex < 0 || h.seatIndex >= this.table.state.config.maxSeats) return false;
    if (!this.chairFree(h.seatIndex) || h.expiresAt <= this.table.now()) return false;
    this.holds.set(h.seatIndex, { reservationId: h.reservationId, playerId: h.playerId, expiresAt: h.expiresAt });
    return true;
  }

  release(reservationId: string): void {
    for (const [i, h] of this.holds) if (h.reservationId === reservationId) this.holds.delete(i);
  }

  /** Free chairs in seat order (not held, not reserved, nobody sitting). */
  freeSeats(): number[] {
    return Array.from({ length: this.table.state.config.maxSeats }, (_, i) => i).filter((i) => this.chairFree(i));
  }

  /**
   * Matchmaker: add up to `count` simulated opponents (practice tables only), never past the target of occupied
   * chairs, so one chair stays free for a person joining at once. Returns how many sat down.
   */
  async fill(count: number): Promise<number> {
    if (!this.table.isCompetitive() || this.table.state.settlementError || this.table.humanSeatedCount() === 0 || this.ledgerPool() === 'ranked') return 0;
    let added = 0;
    await this.table.enqueue(() => {
      const target = balancing.publicTable.target;
      for (const i of this.freeSeats()) {
        const occupied = this.table.state.seats.filter(Boolean).length + this.holds.size;
        if (added >= count || occupied >= target) break;
        this.table.bots.add(i);
        added += 1;
      }
      if (added) {
        this.table.autoDeal = true;
        this.table.dealing.scheduleAutoStart();
        this.table.view.broadcast();
      }
    });
    return added;
  }

  /**
   * Matchmaker: a person waits for this full table. One simulated opponent leaves: at once if it holds no cards,
   * otherwise right after its hand. Returns the chair that becomes free, or -1.
   */
  releaseSim(): number {
    if (this.table.state.settlementError) return -1;
    const sims = [...this.table.players.values()].filter((m) => m.isBot && m.seatIndex !== null && !m.leavePending);
    const idle = sims.find((m) => !this.table.isParticipant(this.table.state.seats[m.seatIndex!]!));
    const pick = idle ?? sims[0];
    if (!pick || pick.seatIndex === null) return -1;
    const seatIndex = pick.seatIndex;
    if (idle) {
      this.table.bots.remove(pick);
      this.table.view.broadcast();
    } else {
      pick.leavePending = true;
      pick.sitOutRequested = true;
    }
    return seatIndex;
  }

  report(): RoomReport {
    const humans = [...this.table.players.values()].filter((m) => !m.isBot && m.seatIndex !== null);
    return {
      humans: humans.length,
      sims: [...this.table.players.values()].filter((m) => m.isBot && m.seatIndex !== null && !m.leavePending).length,
      humanRatings: humans.map((m) => m.comp?.currentRp ?? 1200),
      handRunning: Boolean(this.table.hand && this.table.hand.phase !== 'complete'),
      handEndsAt: this.table.state.nextHandAt ?? null,
    };
  }

  /**
   * Deduplicate only CONFIRMED reports. A report in flight is not sent twice; a failed one
   * is retried with backoff (1 s, 2 s ... 30 s) and always carries the newest state. A confirmed state is also
   * re-sent after MATCH_REPORT_REFRESH_MS on the next broadcast, so a directory that lost its memory re-learns
   * an unchanged table. No local sim fallback: ranked tables stay human-only.
   */
  publish(retry = false): void {
    if (!this.listener) return;
    if (retry) this.retryTimer = null;
    const r = this.report();
    const fp = JSON.stringify([r.humans, r.sims, r.humanRatings, r.handRunning]);
    const fresh = this.table.now() - this.lastReportAt < MATCH_REPORT_REFRESH_MS;
    if (!retry && ((fp === this.lastReport && fresh) || fp === this.inflight)) return;
    if (!retry && this.retryTimer) return; // a retry is due soon and sends the newest state
    this.inflight = fp;
    let sent: void | Promise<unknown>;
    try {
      sent = this.listener.report(r);
    } catch (err) {
      sent = Promise.reject(err);
    }
    Promise.resolve(sent).then(() => {
      if (this.inflight === fp) this.inflight = null;
      this.lastReport = fp;
      this.lastReportAt = this.table.now();
      this.failures = 0;
    }, () => {
      if (this.inflight === fp) this.inflight = null;
      this.lastReport = '';
      this.failures += 1;
      if (this.retryTimer || this.table.disposed) return;
      const wait = Math.min(MATCH_REPORT_RETRY_CAP_MS, 1000 * 2 ** Math.min(this.failures - 1, 5));
      this.retryTimer = setTimeout(() => this.publish(true), wait);
    });
  }
}
