import { between, choose } from '../botProfile';
import { nameKeyOf, type PlayerMeta } from './model';
import type { Table } from './table';

/** A party that never arrives does not keep its friends waiting. */
const EXPECTED_MS = 10 * 60_000;
const ARRIVAL_SECONDS = [3, 11] as const;
/** Every chair is taken: look again soon. */
const RETRY_MS = 5_000;
/** The last person got up. They may come back or go on to the next table with everybody. */
const LINGER_MS = 90_000;
/** Without chips and without an answer from the host. */
const REBUY_PATIENCE_MS = 2 * 60_000;
const HANDS = [60, 160] as const;

/**
 * Simulated friends somebody brings along (worker/socialHub.ts sends them). They are guests with a chair of their own:
 * also at a private table nobody takes it over, they ask the host for new chips, and they leave when the people do.
 */
export class Companions {
  private readonly expected = new Map<string, { name: string; until: number }>();
  private arrival: ReturnType<typeof setTimeout> | null = null;
  private farewell: ReturnType<typeof setTimeout> | null = null;
  /** Who asked for chips, and until when they wait for them. */
  private readonly broke = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(private readonly table: Table) {}

  bring(names: readonly string[]): void {
    if (this.table.isCompetitive() || this.table.tournament.hasBegun()) return;
    for (const name of names) this.expected.set(nameKeyOf(name), { name, until: this.table.now() + EXPECTED_MS });
    void this.table.names.hold();
    this.review();
  }

  /** The party goes on without this table. */
  sendAway(names: readonly string[]): void {
    const keys = new Set(names.map(nameKeyOf));
    for (const key of keys) this.expected.delete(key);
    const leaving = this.seated().filter((m) => keys.has(nameKeyOf(m.name)));
    for (const meta of leaving) this.getUp(meta);
    if (leaving.length) this.table.view.broadcast();
  }

  /** Names this table holds for somebody who has not sat down yet. */
  awaited(): string[] {
    const now = this.table.now();
    for (const [key, e] of this.expected) if (e.until <= now) this.expected.delete(key);
    return [...this.expected.values()].map((e) => e.name);
  }

  forget(name: string): void {
    this.expected.delete(nameKeyOf(name));
  }

  private seated(): PlayerMeta[] {
    return [...this.table.players.values()].filter((m) => m.companion && m.seatIndex !== null);
  }

  /** Whoever sits down or gets up may change what the companions do. */
  review(): void {
    const people = this.table.humanSeatedCount() > 0;
    if (people && this.farewell) {
      clearTimeout(this.farewell);
      this.farewell = null;
    }
    if (!people && !this.farewell && this.seated().length) {
      this.farewell = this.later(LINGER_MS, () => {
        this.farewell = null;
        if (this.table.humanSeatedCount()) return;
        for (const meta of this.seated()) this.getUp(meta);
      });
    }
    if (people && !this.arrival && this.awaited().length) this.scheduleArrival(between(ARRIVAL_SECONDS, this.table.botRng) * 1000);
  }

  private later(ms: number, task: () => void): ReturnType<typeof setTimeout> {
    return setTimeout(() => void this.table.enqueue(() => {
      if (this.table.disposed) return;
      task();
      this.table.view.broadcast();
    }), ms);
  }

  private scheduleArrival(ms: number): void {
    this.arrival = this.later(ms, () => {
      this.arrival = null;
      const [name] = this.awaited();
      if (!name || !this.table.humanSeatedCount()) return;
      if (!this.sitDown(name)) return this.scheduleArrival(RETRY_MS);
      this.table.bots.sync();
      this.table.dealing.scheduleAutoStart();
    });
  }

  private sitDown(name: string): boolean {
    const { seats } = this.table.state;
    const { claimed, promised } = this.table.chairs;
    const open = seats.flatMap((s, i) => (!s && !claimed.has(i) && !promised.has(i) ? [i] : []));
    let chair = open.length ? choose(open, this.table.botRng) : undefined;
    if (chair === undefined) {
      const bot = [...this.table.players.values()].find((m) => {
        const seat = m.isBot && !m.companion ? this.table.seatOf(m) : null;
        return seat && !this.table.isParticipant(seat) && !promised.has(seat.seatIndex) && !claimed.has(seat.seatIndex);
      });
      if (!bot) return false;
      chair = bot.seatIndex!;
      this.table.bots.remove(bot);
    }
    this.expected.delete(nameKeyOf(name));
    this.table.bots.add(chair, name);
    return true;
  }

  stayHands(): number {
    return between(HANDS, this.table.botRng);
  }

  private getUp(meta: PlayerMeta): void {
    const seat = this.table.seatOf(meta);
    if (!seat) return;
    if (this.table.hand && this.table.isLive(seat)) this.table.seating.leaveAfterHand(meta);
    else this.table.bots.remove(meta);
  }

  /** After a hand at a private table: who has had enough, and who needs chips. */
  afterHand(): void {
    if (this.table.tournament.hasBegun()) {
      // Whoever is out goes, everybody else plays to the end.
      for (const meta of this.seated()) if (this.table.seatOf(meta)!.stack <= 0) this.getUp(meta);
      return;
    }
    for (const meta of this.seated()) {
      const seat = this.table.seatOf(meta)!;
      if (seat.stack + meta.pendingStackGrant > 0) {
        this.calm(meta);
        if (meta.profile!.hands >= meta.profile!.handLimit) this.getUp(meta);
      } else if (!this.broke.has(meta.playerId)) {
        this.table.host.askForChips(meta, this.table.state.config.startingStack);
        this.broke.set(meta.playerId, this.later(REBUY_PATIENCE_MS, () => {
          this.calm(meta);
          const now = this.table.seatOf(meta);
          if (now && now.stack + meta.pendingStackGrant <= 0) this.getUp(meta);
        }));
      } else if (!this.table.state.pendingRebuys.some((r) => r.playerId === meta.playerId)) this.getUp(meta);
    }
  }

  private calm(meta: PlayerMeta): void {
    const timer = this.broke.get(meta.playerId);
    if (timer) clearTimeout(timer);
    this.broke.delete(meta.playerId);
  }

  dispose(): void {
    for (const timer of [this.arrival, this.farewell, ...this.broke.values()]) if (timer) clearTimeout(timer);
  }
}
