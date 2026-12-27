import type { BotStyle } from '../shared/engine/botBrain';
import type { ServerTableState } from '../shared/engine/pokerEngine';
import type { ClientMessage, PublicTableState } from '../shared/types/protocol';
import type { CasualReport } from './matchmaking/casualPool';
import type { RoomReport } from './matchmaking/matchmaker';
import type { RoomSetupInput } from './roomConfig';
import type { PlayerMeta, Seated } from './table/model';
import type { MatchListener, PokerTableOptions, RegularNameClient, RoomInfo, TableAccount } from './table/options';
import { Table } from './table/table';

/**
 * One table of the server, whatever carries its messages: the room (pokerRoom.ts) and the matchmaker (worker/) use it,
 * the tests too. The game itself is in party/table/, one file per topic, around `Table` (table/table.ts).
 */
export class PokerTable {
  private readonly table: Table;

  constructor(opts: PokerTableOptions) {
    this.table = new Table(opts);
  }

  /* ------------------------------------------- the room ------------------------------------------- */

  /** The rules of an empty table nobody opened yet. False when it already has some or somebody sits there. */
  configure(setup: RoomSetupInput): Promise<boolean> {
    return this.table.setup.configure(setup);
  }

  getRoomInfo(): RoomInfo {
    return this.table.setup.info();
  }

  /**
   * `params` = URL query: rules of the table (its creator), `pid` + `token` (coming back), `pw` (password).
   * `account`: who is signed in on this browser, never taken from the browser's own word.
   */
  connect(connId: string, params: Record<string, string | undefined> = {}, account: TableAccount | 'unreachable' | null = null): Promise<void> {
    return this.table.connections.open(connId, params, account);
  }

  disconnect(connId: string): Promise<void> {
    return this.table.connections.close(connId);
  }

  /** Counts one frame of this socket for the flood control. False: it sent too many. */
  mayTalk(connId: string): boolean {
    return this.table.connections.takeToken(connId);
  }

  /** A frame as it came from the browser. */
  handleRaw(connId: string, raw: unknown): Promise<void> {
    return this.table.messages.receive(connId, raw);
  }

  /** A message whose shape is already checked. */
  handleMessage(connId: string, msg: ClientMessage): Promise<void> {
    return this.table.messages.handle(connId, msg);
  }

  /** The exact payload a given viewer would receive (null = spectator). */
  viewFor(playerId: string | null): PublicTableState {
    return this.table.view.seenBy(playerId);
  }

  /** Resolves once every queued message and timer task has run. */
  idle(): Promise<void> {
    return this.table.idle();
  }

  dispose(): void {
    this.table.dispose();
  }

  /** The room outbox has space again: lifts the halt it caused. */
  outboxDrained(): boolean {
    return this.table.settlement.outboxDrained();
  }

  /* ----------------------------------- match directory (worker/) ---------------------------------- */

  /** Gets the occupancy of a public table whenever it changes. */
  set onCasualReport(listener: (report: CasualReport) => void) {
    this.table.view.onCasualReport = listener;
  }

  attachRegulars(client: RegularNameClient): void {
    this.table.names.attach(client);
  }

  prepareRegulars(): Promise<void> {
    return this.table.names.prepare();
  }

  /* --------------------------------------- friends (worker/) -------------------------------------- */

  whoIs(playerId: string): Seated | null {
    return this.table.seating.whoIs(playerId);
  }

  /** Somebody signed in to this account sits here. */
  seats(accountId: string): boolean {
    return this.table.challenges.isSeated(accountId);
  }

  /** Simulated friends of somebody who is about to sit down here. */
  bringAlong(names: readonly string[]): Promise<void> {
    return this.table.enqueue(() => this.table.companions.bring(names));
  }

  sendAway(names: readonly string[]): Promise<void> {
    return this.table.enqueue(() => this.table.companions.sendAway(names));
  }

  /** This simulated player sits here or is about to. */
  hosts(name: string): boolean {
    return this.table.names.has(name);
  }

  /** Somebody comes to watch this simulated player. */
  expectRegular(name: string): void {
    this.table.names.expect(name);
  }

  attachMatchmaker(listener: MatchListener): void {
    this.table.matchmaking.attach(listener);
  }

  matchHold(h: { reservationId: string; playerId: string; seatIndex: number; expiresAt: number }): boolean {
    return this.table.matchmaking.hold(h);
  }

  matchRelease(reservationId: string): void {
    this.table.matchmaking.release(reservationId);
  }

  matchFreeSeats(): number[] {
    return this.table.matchmaking.freeSeats();
  }

  matchFill(count: number): Promise<number> {
    return this.table.matchmaking.fill(count);
  }

  matchReleaseSim(): number {
    return this.table.matchmaking.releaseSim();
  }

  matchReport(): RoomReport {
    return this.table.matchmaking.report();
  }

  /* ------------------------------ only for tests, never sent anywhere ----------------------------- */

  /** Raw server state including the deck. */
  debugServerState(): ServerTableState {
    return this.table.state;
  }

  debugStats(): { connections: number; players: number; departed: number; queuedMessages: number } {
    const { conns, players, seating, messages } = this.table;
    return { connections: conns.size, players: players.size, departed: seating.departed.size, queuedMessages: messages.queued };
  }

  debugBotStyle(seatIndex: number): BotStyle | null {
    return this.metaAt(seatIndex)?.profile?.style ?? null;
  }

  debugBotTimerPending(): boolean {
    return this.table.botTurns.timer !== null;
  }

  debugCompetitive(seatIndex: number): { activeHands: number; consecutiveTimeoutHands: number; isAfk: boolean; pendingKick: boolean } | null {
    const c = this.metaAt(seatIndex)?.comp;
    return c ? { activeHands: c.activeHands, consecutiveTimeoutHands: c.consecutiveTimeoutHands, isAfk: c.isAfk, pendingKick: c.pendingKick } : null;
  }

  /** As if the player had timed out twice in a row. */
  debugMarkAfk(seatIndex: number): void {
    const meta = this.metaAt(seatIndex);
    if (meta?.comp) this.table.competitive.markAfk(meta);
  }

  debugRegularPool(): string[] {
    return this.table.names.pooled();
  }

  private metaAt(seatIndex: number): PlayerMeta | undefined {
    const seat = this.table.state.seats[seatIndex];
    return seat ? this.table.players.get(seat.playerId) : undefined;
  }
}
