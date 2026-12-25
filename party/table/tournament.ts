import { LEVELS } from '../../shared/tournament/rules';
import type { HandState, PlayerMeta } from './model';
import type { Table } from './table';

/**
 * A private table played as a tournament (`config.tournament`): whoever sits there at the first deal plays, nobody joins or
 * buys in later, the blinds rise by the clock between two hands, and whoever has no chips left has their place.
 */
export class Tournament {
  /** Everybody who began, by player id. */
  private readonly field = new Map<string, string>();
  /** Time left in the level while the table pauses. */
  private leftMs: number | null = null;

  constructor(private readonly table: Table) {}

  isOn(): boolean {
    return Boolean(this.table.state.config.tournament);
  }

  /** Cards were dealt once: the players are set. */
  hasBegun(): boolean {
    return Boolean(this.table.state.tournament);
  }

  isRunning(): boolean {
    return this.hasBegun() && !this.table.state.tournament!.over;
  }

  isOver(): boolean {
    return Boolean(this.table.state.tournament?.over);
  }

  /** Plays for the win: has chips, or fights for them in the hand on the table. */
  private inIt(playerId: string): boolean {
    return this.field.has(playerId) && !this.table.state.tournament!.places.some((p) => p.playerId === playerId);
  }

  private remaining(): string[] {
    return [...this.field.keys()].filter((id) => this.inIt(id));
  }

  /** Nobody waits for somebody who is away or sits out: their blinds are paid, their cards go away. */
  isAbsent(meta: PlayerMeta | undefined): boolean {
    return this.isRunning() && Boolean(meta && !meta.isBot && (meta.connIds.size === 0 || meta.sitOutRequested));
  }

  /** Right before the cards are dealt to `playerIds`. */
  beforeDeal(playerIds: readonly string[]): void {
    if (!this.isOn()) return;
    const { state } = this.table;
    if (!state.tournament) {
      for (const id of playerIds) this.field.set(id, this.table.players.get(id)!.name);
      state.tournament = { level: 0, nextLevelAt: this.levelEnd(0), field: this.field.size, places: [], over: false };
      this.setBlinds(0);
      return;
    }
    const { level, nextLevelAt } = state.tournament;
    if (nextLevelAt === null || this.table.now() < nextLevelAt) return;
    state.tournament = { ...state.tournament, level: level + 1, nextLevelAt: this.levelEnd(level + 1) };
    this.setBlinds(level + 1);
  }

  private levelEnd(level: number): number | null {
    return level < LEVELS.length - 1 ? this.table.now() + this.table.state.config.tournament!.levelMin * 60_000 : null;
  }

  /** Not kept across a restart: a new tournament at this table begins at the bottom again. */
  private setBlinds(level: number): void {
    const [smallBlind, bigBlind] = LEVELS[level];
    this.table.state.config = { ...this.table.state.config, smallBlind, bigBlind };
  }

  followPause(): void {
    const t = this.table.state.tournament;
    if (!t || t.over) return;
    const now = this.table.now();
    if (this.table.state.isPaused) {
      this.leftMs = t.nextLevelAt === null ? null : Math.max(0, t.nextLevelAt - now);
      this.table.state.tournament = { ...t, nextLevelAt: null };
    } else if (this.leftMs !== null) {
      this.table.state.tournament = { ...t, nextLevelAt: now + this.leftMs };
      this.leftMs = null;
    }
  }

  /** The hand is paid: whoever lost the last chip is out. Of two in one hand the one who had more comes first. */
  afterHand(hand: HandState): void {
    if (!this.isRunning()) return;
    const out = [...hand.starts]
      .filter(([id]) => this.inIt(id) && this.chipsOf(id) === 0)
      .sort(([, a], [, b]) => a.startChips - b.startChips);
    for (const [id] of out) this.place(id);
    this.finishIfDecided();
  }

  /** Somebody gets up or has to go: what they still had is out of the game. */
  left(playerId: string): void {
    if (!this.isRunning() || !this.inIt(playerId)) return;
    this.place(playerId);
    this.finishIfDecided();
  }

  private chipsOf(playerId: string): number {
    const meta = this.table.players.get(playerId);
    return meta ? this.table.seatOf(meta)?.stack ?? 0 : 0;
  }

  private place(playerId: string): void {
    const t = this.table.state.tournament!;
    const place = this.remaining().length;
    const meta = this.table.players.get(playerId);
    const seat = meta && this.table.seatOf(meta);
    if (seat) seat.place = place;
    this.table.state.tournament = { ...t, places: [{ playerId, name: this.field.get(playerId)!, place }, ...t.places] };
  }

  private finishIfDecided(): void {
    const rest = this.remaining();
    if (rest.length !== 1) return;
    this.place(rest[0]);
    this.table.state.tournament = { ...this.table.state.tournament!, nextLevelAt: null, over: true };
    this.table.autoDeal = false;
    this.table.dealing.clearAutoStartTimer();
  }
}
