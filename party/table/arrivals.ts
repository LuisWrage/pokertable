import { between, choose } from '../botProfile';
import { balancing } from '../config/balancing.config';
import type { PokerTable } from '../pokerTable';
import { arrivalDelayMs, drawCrowd, followsClosely, pairDelayMs, type Crowd } from '../publicCrowd';

/** When simulated players come to a table that seats its own guests. A table of the matchmaker never uses this. */
export class Arrivals {
  // Local seat lifecycle only. No cross-room search, queue or skill matching.
  readonly coolingSeats = new Set<number>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private firstJoinAt: number | null = null;
  /** Public table of a player: current demand (redrawn every few dozen hands), and whether a second guest follows. */
  private crowd: Crowd | null = null;
  private pairFollows = false;

  constructor(private readonly table: PokerTable) {}

  private crowdNow(): Crowd {
    if (!this.crowd || this.table.handCounter >= this.crowd.redrawAtHand) {
      this.crowd = drawCrowd(this.table.state.config.maxSeats, this.table.now(), this.table.handCounter, this.table.botRng);
    }
    return this.crowd;
  }

  cancel(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.firstJoinAt = null;
    this.coolingSeats.clear();
  }

  freeSeat(): number {
    if (this.table.isOpenTable()) {
      // The first guest comes once somebody sits; after that the table lives on while anyone is there.
      if (!this.table.autoDeal || this.table.state.seats.filter(Boolean).length >= this.crowdNow().target) return -1;
      const free = this.table.state.seats.flatMap((s, i) => (!s && !this.table.reservedSeats.has(i) && !this.table.seatReservations.has(i) ? [i] : []));
      return free.length ? choose(free, this.table.botRng) : -1;
    }
    if (this.table.publicCasual && this.table.state.seats.filter(Boolean).length >= balancing.publicTable.target) return -1;
    return this.table.state.seats.findIndex((s, i) => !s && !this.table.reservedSeats.has(i) && !this.table.matchmaking.isHeld(i) &&
      !this.table.seatReservations.has(i) && (this.table.isCompetitive() || this.table.publicCasual || this.coolingSeats.has(i)));
  }

  schedule(): void {
    // Public tables: the matchmaker decides arrivals (matchFill); no second, local refill timer for the same chair.
    // A matchmaker code owns its arrivals even before the first RPC attached the listener.
    if (this.table.matchmaking.listener || this.table.codePool) return;
    if (this.timer !== null || this.table.state.isPaused || !this.table.humanPresent() || this.freeSeat() < 0) return;
    const { fresh, fillSeconds } = balancing.publicTable;
    const count = this.table.state.seats.filter(Boolean).length;
    const now = this.table.now();
    this.firstJoinAt ??= now;
    let delay = between(fillSeconds, this.table.botRng) * 1000;
    if (this.table.isCompetitive() && this.table.handCounter === 0 && count <= 2) {
      const window = count === 1 ? fresh.secondAtSeconds : fresh.thirdAtSeconds;
      delay = Math.max(0, this.firstJoinAt + between(window, this.table.botRng) * 1000 - now);
    } else if ((this.table.isCompetitive() || this.table.publicCasual) && count >= 3 && !this.coolingSeats.size) {
      delay = between(fresh.furtherGapSeconds, this.table.botRng) * 1000;
    }
    if (this.table.isOpenTable()) {
      delay = this.pairFollows ? pairDelayMs(this.table.botRng)
        : arrivalDelayMs(this.crowdNow(), count, this.table.state.config.maxSeats, this.table.handCounter, this.table.botRng);
      this.pairFollows = false;
    }
    const timer = setTimeout(() => {
      void this.table.enqueue(() => {
        if (this.timer !== timer) return;
        this.timer = null;
        if (!this.table.humanPresent() || this.table.state.isPaused ||
            (!this.table.isCompetitive() && !this.table.isOpenTable() && !this.table.state.config.fillEmptySeatsWithBots)) return;
        // A person may have taken the original chair while this callback was pending.
        const index = this.freeSeat();
        if (index < 0) return;
        this.table.addBot(index);
        if (this.table.isOpenTable()) this.pairFollows = followsClosely(this.table.state.seats.filter(Boolean).length, this.table.botRng);
        this.table.syncBotSeats();
        this.table.broadcastState();
      });
    }, this.table.timings.botArrivalMs ?? delay);
    this.timer = timer;
  }
}
