import { getTier, type CompetitiveTier } from '../src/competitive/tiers';
import type { BotStyle } from '../src/engine/botBrain';
import { createCasualEconomyAdapter } from '../src/engine/economyHooks';
import {
  computeBlindAndFirstActorSeats,
  createShuffledDeck,
  sanitizeStateForPlayer,
  type PotContribution,
  type ServerSeatState,
  type ServerTableState,
} from '../src/engine/pokerEngine';
import type { EconomyAdapter } from '../src/types/economy';
import type {
  CardCode,
  ClientMessage,
  LedgerEntry,
  PublicTableState,
  ServerMessage,
  Street,
} from '../src/types/protocol';
import { isPublicCasual } from '../src/utils/publicCasual';
import { parseClientMessage } from './clientMessages';
import { balancing } from './config/balancing.config';
import type { CasualReport } from './matchmaking/casualPool';
import type { RoomReport } from './matchmaking/matchmaker';
import { migrateRoom, outboxFull, pruneDelivered, type RoomStorageLike } from './persistence/outbox';
import { pruneForCapacity } from './persistence/transport';
import {
  bracketOfCode,
  buildCompetitiveRoomConfig,
  buildRoomConfig,
  parseCompetitiveRoomCode,
  randomHex,
  type RoomSetupInput,
  type SetupStore,
} from './roomConfig';
import { Arrivals } from './table/arrivals';
import { Betting } from './table/betting';
import { BotNames } from './table/botNames';
import { BotSocial } from './table/botSocial';
import { BotTurns } from './table/botTurns';
import { Bots } from './table/bots';
import { Chairs } from './table/chairs';
import { CompetitiveSessions } from './table/competitive';
import { Connections } from './table/connections';
import { Emotes } from './table/emotes';
import { HandEnd } from './table/handEnd';
import { HostControls } from './table/hostControls';
import { Matchmaking } from './table/matchmaking';
import { applyLoadout, emptyTable, type ConnInfo, type HandState, type PlayerMeta } from './table/model';
import {
  DEFAULT_TIMINGS,
  LIMITS,
  type MatchListener,
  type PokerTableOptions,
  type RegularNameClient,
  type RoomInfo,
  type TableTimings,
  type TableTransport,
} from './table/options';
import { PhaseClock } from './table/phaseClock';
import { Reveal } from './table/reveal';
import { Seating } from './table/seating';
import { Settlement } from './table/settlement';
import { RoomSetup } from './table/setup';

/**
 * One room of the poker table: transport-agnostic and server-authoritative. The room wrapper (pokerRoom.ts) hands in
 * raw frames and gets sanitized views back.
 */
export class PokerTable {
  readonly roomCode: string;
  readonly economy: EconomyAdapter;
  private readonly transport: TableTransport;
  readonly timings: TableTimings;
  private readonly deckFactory: () => CardCode[];
  readonly now: () => number;
  /** When this room object came up (opening time of the table for the ledger). */
  readonly openedMs: number;
  /** Called after a hand was durably settled, so the host can wake the outbox transport. */
  readonly onSettled?: () => void;
  readonly logger: Pick<Console, 'error'>;

  state: ServerTableState;
  readonly conns = new Map<string, ConnInfo>();
  /** Seated players only. Players who leave are moved to `departed` (compact, capped). */
  readonly players = new Map<string, PlayerMeta>();
  /** Per connection: fingerprint + viewer of the last state:sync (skip identical re-sends). */
  readonly synced = new Map<string, { fp: string; playerId: string | null }>();
  private queuedMessages = 0;
  hand: HandState | null = null;
  readonly storage?: RoomStorageLike;
  /**
   * Pool fixed by a matchmaker code (`COMP-<TIER>-M<P|R>…`) from construction on. Such a room never
   * runs the local arrival timer: only the matchmaker seats simulated opponents, and never on a ranked table.
   */
  readonly codePool: 'practice' | 'ranked' | null;
  readonly publicCasual: boolean;
  onCasualReport?: (report: CasualReport) => void;
  private lastCasualReport = '';
  private lastReportAt = 0;
  handCounter = 0;
  autoDeal = false;
  readonly setupStore?: SetupStore;

  private autoStartTimer: ReturnType<typeof setTimeout> | null = null;
  readonly botRng: () => number;
  private queue: Promise<void> = Promise.resolve();
  disposed = false;

  readonly clock = new PhaseClock(this);
  readonly names = new BotNames(this);
  readonly matchmaking = new Matchmaking(this);
  readonly arrivals = new Arrivals(this);
  readonly emotes = new Emotes(this);
  readonly reveal = new Reveal(this);
  readonly botSocial = new BotSocial(this);
  readonly botTurns = new BotTurns(this);
  readonly bots = new Bots(this);
  readonly competitive = new CompetitiveSessions(this);
  readonly chairs = new Chairs(this);
  readonly host = new HostControls(this);
  readonly seating = new Seating(this);
  readonly connections = new Connections(this);
  readonly setup = new RoomSetup(this);
  readonly betting = new Betting(this);
  readonly settlement = new Settlement(this);
  readonly handEnd = new HandEnd(this);

  constructor(opts: PokerTableOptions) {
    this.roomCode = opts.roomCode;
    this.publicCasual = isPublicCasual(this.roomCode);
    this.transport = opts.transport;
    this.economy = opts.economy ?? createCasualEconomyAdapter();
    this.timings = { ...DEFAULT_TIMINGS, ...opts.timings };
    this.deckFactory = opts.deckFactory ?? createShuffledDeck;
    this.now = opts.now ?? (() => Date.now());
    this.openedMs = this.now();
    this.onSettled = opts.onSettled;
    this.logger = opts.logger ?? console;
    this.botRng = opts.botRng ?? Math.random;
    this.matchmaking.listener = opts.match ?? null;
    this.codePool = bracketOfCode(this.roomCode)?.pool ?? null;
    const competitiveTier = parseCompetitiveRoomCode(this.roomCode);
    if (competitiveTier) {
      this.storage = opts.storage;
      if (this.storage) migrateRoom(this.storage, this.now());
      // Competitive tables are configured by their code alone (fixed tier rules, never by query / HTTP setup).
      this.state = emptyTable(this.roomCode, buildCompetitiveRoomConfig(this.roomCode, competitiveTier));
      this.state.competitive = { tierId: competitiveTier, shotClockSec: this.state.config.turnTimerSec, rabbitHuntEnabled: false };
      this.setup.configured = true;
    } else if (this.publicCasual) {
      this.state = emptyTable(this.roomCode, buildRoomConfig(this.roomCode, {
        smallBlind: 5, bigBlind: 10, startingStack: balancing.stacks.startBB * 10,
        maxSeats: balancing.publicTable.seats, turnTimerSec: 25, fillEmptySeatsWithBots: true,
      }));
      this.setup.configured = true;
      this.bots.classicSeat = this.botRng() < 0.28 ? 1 : -1;
    } else {
      this.setupStore = opts.setupStore;
      const saved = this.setupStore?.load() ?? null;
      this.state = emptyTable(this.roomCode, saved?.config ?? buildRoomConfig(this.roomCode, null));
      if (saved) {
        this.setup.passwordHash = saved.passwordHash;
        this.setup.inviteKey = saved.inviteKey;
        this.setup.configured = true;
      }
    }
  }

  /* ---------------------------------- public entry points --------------------------------- */

  /** Raw inbound frame from a WebSocket. Flood control happens here, before anything is queued. */
  handleRaw(connId: string, raw: unknown): Promise<void> {
    if (!this.connections.takeToken(connId)) return Promise.resolve();
    if (this.queuedMessages >= LIMITS.maxQueuedMessages) {
      this.sendError(connId, 'SERVER_BUSY', 'Der Tisch ist gerade überlastet — Nachricht verworfen.');
      return Promise.resolve();
    }
    const parsed = parseClientMessage(raw);
    if (!parsed.ok) {
      this.sendError(connId, parsed.code, parsed.message);
      return Promise.resolve();
    }
    return this.handleMessage(connId, parsed.msg);
  }

  /** Structurally validated client message. */
  handleMessage(connId: string, msg: ClientMessage): Promise<void> {
    this.queuedMessages += 1;
    return this.enqueue(() => this.dispatch(connId, msg)).finally(() => {
      this.queuedMessages -= 1;
    });
  }

  /** HTTP POST setup. Returns false if the room is already configured / occupied. */
  configure(setup: RoomSetupInput): Promise<boolean> {
    let ok = false;
    return this.enqueue(async () => {
      ok = await this.setup.apply(setup, null);
      if (ok) {
        this.bots.sync();
        this.broadcastState();
      }
    }).then(() => ok);
  }

  getRoomInfo(): RoomInfo {
    const c = this.state.config;
    return {
      roomCode: this.roomCode,
      configured: this.setup.configured,
      hasPassword: this.setup.passwordHash !== null,
      mode: c.mode,
      maxSeats: c.maxSeats,
      seatsTaken: this.state.seats.filter(Boolean).length,
      smallBlind: c.smallBlind,
      bigBlind: c.bigBlind,
      startingStack: c.startingStack,
      turnTimerSec: c.turnTimerSec,
      handInProgress: this.hand !== null,
    };
  }

  /** The exact payload a given viewer would receive (null = spectator). */
  viewFor(playerId: string | null): PublicTableState {
    this.refreshDerivedState();
    return sanitizeStateForPlayer(this.state, playerId);
  }

  /** Resolves once every queued message/timer task has been processed. */
  idle(): Promise<void> {
    return this.queue;
  }

  /** TEST/DEBUG ONLY — raw server state including the deck. Never send this anywhere. */
  debugServerState(): ServerTableState {
    return this.state;
  }

  /** TEST/DEBUG ONLY — sizes of the internal bookkeeping maps. */
  debugStats(): { connections: number; players: number; departed: number; queuedMessages: number } {
    return {
      connections: this.conns.size,
      players: this.players.size,
      departed: this.seating.departed.size,
      queuedMessages: this.queuedMessages,
    };
  }

  /** TEST/DEBUG ONLY — style of the bot on a seat (never part of any broadcast). */
  debugBotStyle(seatIndex: number): BotStyle | null {
    const seat = this.state.seats[seatIndex];
    return seat ? this.players.get(seat.playerId)?.profile?.style ?? null : null;
  }

  /** TEST/DEBUG ONLY — whether a bot move is currently scheduled. */
  debugBotTimerPending(): boolean {
    return this.botTurns.timer !== null;
  }

  dispose(): void {
    this.disposed = true;
    this.matchmaking.dispose();
    this.names.dispose();
    this.arrivals.cancel();
    this.botSocial.cancelAll();
    this.betting.clearTurnTimer();
    this.clock.clear();
    this.clearAutoStartTimer();
    for (const meta of this.players.values()) this.competitive.clearTimers(meta);
  }

  /** TEST/DEBUG ONLY — server-side competitive bookkeeping of a seat. */
  debugCompetitive(seatIndex: number): { activeHands: number; consecutiveTimeoutHands: number; isAfk: boolean; pendingKick: boolean } | null {
    const seat = this.state.seats[seatIndex];
    const c = seat ? this.players.get(seat.playerId)?.comp : null;
    return c ? { activeHands: c.activeHands, consecutiveTimeoutHands: c.consecutiveTimeoutHands, isAfk: c.isAfk, pendingKick: c.pendingKick } : null;
  }

  /** TEST/DEBUG ONLY — force the AFK state of a seat (as if it had timed out twice in a row). */
  debugMarkAfk(seatIndex: number): void {
    const seat = this.state.seats[seatIndex];
    const meta = seat ? this.players.get(seat.playerId) : undefined;
    if (meta?.comp) this.competitive.markAfk(meta);
  }

  attachRegulars(client: RegularNameClient): void {
    return this.names.attach(client);
  }

  debugRegularPool(): string[] {
    return this.names.pooled();
  }

  prepareRegulars(): Promise<void> {
    return this.names.prepare();
  }

  attachMatchmaker(listener: MatchListener): void {
    return this.matchmaking.attach(listener);
  }

  matchHold(h: { reservationId: string; playerId: string; seatIndex: number; expiresAt: number }): boolean {
    return this.matchmaking.hold(h);
  }

  matchRelease(reservationId: string): void {
    return this.matchmaking.release(reservationId);
  }

  matchFreeSeats(): number[] {
    return this.matchmaking.freeSeats();
  }

  matchFill(count: number): Promise<number> {
    return this.matchmaking.fill(count);
  }

  matchReleaseSim(): number {
    return this.matchmaking.releaseSim();
  }

  matchReport(): RoomReport {
    return this.matchmaking.report();
  }

  connect(connId: string, params: Record<string, string | undefined> = {}): Promise<void> {
    return this.connections.open(connId, params);
  }

  disconnect(connId: string): Promise<void> {
    return this.connections.close(connId);
  }

  outboxDrained(): boolean {
    return this.settlement.outboxDrained();
  }

  /* --------------------------------------- plumbing --------------------------------------- */

  enqueue(fn: () => void | Promise<void>): Promise<void> {
    const run = this.queue.then(fn).catch((err: unknown) => {
      this.logger.error('[pokerTable] task failed', err);
    });
    this.queue = run;
    return run;
  }

  send(connId: string, msg: ServerMessage): void {
    try {
      this.transport.send(connId, msg);
    } catch (err) {
      this.logger.error('[pokerTable] send failed', err);
    }
  }

  sendError(connId: string, code: string, message: string): void {
    this.send(connId, { type: 'error', code, message });
  }

  closeConn(connId: string, code: number, reason: string): void {
    try {
      this.transport.close?.(connId, code, reason);
    } catch (err) {
      this.logger.error('[pokerTable] close failed', err);
    }
  }

  /**
   * Sends state:sync to every authorized connection whose view actually changed since the
   * last sync (server-state fingerprint + viewer identity). Rejected / no-op messages cost one
   * fingerprint and send nothing.
   */
  broadcastState(): void {
    this.refreshDerivedState();
    this.matchmaking.publish();
    if (this.onCasualReport && this.isPublic()) {
      // People only: a server seat makes room for a person, so it never blocks a chair in the directory.
      const report = { watching: this.conns.size, occupied: this.state.seats.filter(s => s && !this.players.get(s.playerId)?.isBot).length,
        running: !!this.hand && this.hand.phase !== 'complete',
        ...(this.publicCasual ? {} : { seats: this.state.config.maxSeats, closed: this.state.isPaused }) };
      const key = JSON.stringify(report);
      if (key !== this.lastCasualReport || this.now() - this.lastReportAt > 30000) {
        this.lastCasualReport = key;
        this.lastReportAt = this.now();
        this.onCasualReport(report);
      }
    }
    const fp = JSON.stringify(this.state);
    for (const [connId, info] of this.conns) {
      if (!info.authorized) continue; // password rooms: no state before authorization
      const last = this.synced.get(connId);
      if (last && last.fp === fp && last.playerId === info.playerId) continue;
      this.synced.set(connId, { fp, playerId: info.playerId });
      // ANTI-CHEAT: every connection only ever receives its own sanitized view.
      this.send(connId, { type: 'state:sync', state: sanitizeStateForPlayer(this.state, info.playerId), now: this.now() });
    }
  }

  broadcast(msg: ServerMessage): void {
    for (const [connId, info] of this.conns) if (info.authorized) this.send(connId, msg);
  }

  /* ------------------------------------- dispatching -------------------------------------- */

  private async dispatch(connId: string, msg: ClientMessage): Promise<void> {
    const conn = this.conns.get(connId);
    if (!conn) return; // connection already gone
    if (msg.type === 'seat:join') {
      await this.seating.handleJoin(connId, conn, msg);
      return;
    }
    // Password rooms: an unauthorized socket may only authorize itself via seat:join.
    if (!conn.authorized) return;
    const seated = conn.playerId ? this.players.get(conn.playerId) ?? null : null;
    if (!seated) {
      this.sendError(connId, 'NOT_SEATED', 'Du sitzt nicht am Tisch.');
      return;
    }
    if (this.isCompetitive()) {
      // Fixed competitive rules: no host controls (blinds, pause, bots, kick), no rebuys, no rabbit hunt.
      if (
        msg.type.startsWith('admin:') ||
        msg.type.startsWith('host:') ||
        msg.type === 'game:requestRebuy' ||
        msg.type === 'table:revealRemainingBoard'
      ) {
        this.sendError(connId, 'COMPETITIVE_LOCKED', 'Im Competitive-Modus gelten feste Tischregeln.');
        return;
      }
    } else if (msg.type === 'table:voteKickAfk' || msg.type === 'table:confirmPresence') {
      this.sendError(connId, 'NOT_COMPETITIVE', 'Nur an Competitive-Tischen möglich.');
      return;
    }
    if ((msg.type.startsWith('admin:') || msg.type.startsWith('host:')) && seated.playerId !== this.host.playerId) {
      this.sendError(connId, 'NOT_HOST', 'Nur der Host darf das.');
      return;
    }

    switch (msg.type) {
      case 'seat:leave':
        await this.seating.handleLeave(seated);
        break;
      case 'seat:sitOut':
        this.seating.handleSitOut(connId, seated, msg.sittingOut);
        break;
      case 'game:action':
        this.betting.handleAction(connId, seated, msg);
        break;
      case 'game:showCards':
        this.reveal.handleShowCards(connId, seated, msg);
        break;
      case 'game:requestRebuy':
        if (this.isPublic()) {
          const seat = this.seatOf(seated);
          if (!seat || seat.stack > 0 || seated.pendingStackGrant || this.isParticipant(seat)) {
            this.sendError(connId, 'INVALID_AMOUNT', 'Erst nach der Hand mit leerem Stack nachkaufen.');
            return;
          }
          this.host.handleRequestRebuy(connId, seated, this.state.config.startingStack);
          await this.host.handleApproveRebuy(connId, seated.playerId, true);
          if (seat.stack > 0) this.seating.handleSitOut(connId, seated, false);
        } else this.host.handleRequestRebuy(connId, seated, msg.amount);
        break;
      case 'emoji:send':
        this.emotes.handleSticker(connId, conn, seated, msg.emojiId);
        return; // emoji does not change table state
      case 'table:throwTomato':
        this.emotes.handleThrowTomato(connId, seated, msg.targetSeatIndex);
        return; // the throw does not change table state
      case 'cosmetics:equip': {
        const seat = this.seatOf(seated);
        if (seat) applyLoadout(seat, msg.loadout);
        break;
      }
      case 'table:revealRemainingBoard':
        this.reveal.handleRevealRemainingBoard(connId, seated);
        break;
      case 'admin:pause':
        this.host.handlePause(msg.paused);
        break;
      case 'admin:approveRebuy':
        await this.host.handleApproveRebuy(connId, msg.playerId, msg.approved);
        break;
      case 'admin:updateBlinds':
        this.host.handleUpdateBlinds(connId, msg.smallBlind, msg.bigBlind);
        break;
      case 'admin:forceSitOut':
        this.host.handleForceSitOut(connId, msg.playerId);
        break;
      case 'admin:kick':
        await this.host.handleKick(connId, seated, msg.playerId);
        break;
      case 'admin:startHand':
        this.host.handleStartHand(connId);
        break;
      case 'host:setFillBots':
        this.host.handleSetFillBots(msg.enabled);
        break;
      case 'table:voteKickAfk':
        this.competitive.handleVoteKick(connId, seated, msg.targetSeatIndex);
        break;
      case 'table:confirmPresence':
        this.competitive.handleConfirmPresence(seated);
        break;
    }
    this.broadcastState(); // no-op when nothing visible changed
  }

  /* ------------------------------------ seats & sessions ---------------------------------- */

  /* ---------------------------------------- admin ----------------------------------------- */

  /* ---------------------------------------- rebuys ---------------------------------------- */

  /* ---------------------------------------- emojis ---------------------------------------- */

  /* ---------------------------------------- tomato ---------------------------------------- */

  /* ----------------------------------------- bots ----------------------------------------- */

  isBotSeat(seatIndex: number): boolean {
    const seat = this.state.seats[seatIndex];
    return Boolean(seat && this.players.get(seat.playerId)?.isBot);
  }

  humanSeatedCount(): number {
    let n = 0;
    for (const m of this.players.values()) if (!m.isBot && m.seatIndex !== null) n += 1;
    return n;
  }

  hasAudience(): boolean {
    return [...this.conns.values()].some(c => c.authorized && !(this.isCompetitive() && c.lastPlayerId));
  }

  /** Once a game has started, a connected spectator or busted seat may keep watching. */
  private canDeal(eligible: number[]): boolean {
    return eligible.length >= 2 && (eligible.some((i) => !this.isBotSeat(i)) || (this.autoDeal && this.hasAudience()));
  }

  /** Table a player created as public (CLUB code). The built-in rounds are `publicCasual`. */
  isOpenTable(): boolean {
    return this.state.config.visibility === 'public';
  }

  isPublic(): boolean {
    return this.publicCasual || this.isOpenTable();
  }

  /* --------------------------------------- hand flow -------------------------------------- */

  private eligibleSeatIndices(): number[] {
    const out: number[] = [];
    for (const seat of this.state.seats) {
      if (!seat) continue;
      const meta = this.players.get(seat.playerId);
      if (!meta || meta.sitOutRequested || !seat.isConnected) continue;
      if (seat.stack <= 0) continue;
      out.push(seat.seatIndex);
    }
    return out;
  }

  scheduleAutoStart(): void {
    if (!this.autoDeal || this.hand || this.state.isPaused || this.autoStartTimer) return;
    const eligible = this.eligibleSeatIndices();
    if (!this.canDeal(eligible)) return;
    const opening = this.isCompetitive() && this.handCounter === 0;
    if (opening && eligible.length < 3 && this.humanSeatedCount() === 1) return;
    this.autoStartTimer = setTimeout(() => {
      void this.enqueue(() => {
        this.autoStartTimer = null;
        if (this.tryStartHand()) this.broadcastState();
      });
    }, opening && this.timings.botArrivalMs === null
      ? balancing.publicTable.fresh.countdownSeconds * 1000 : this.timings.autoStartDelayMs);
  }

  tryStartHand(): boolean {
    if (this.hand || this.state.isPaused) return false;
    const eligible = this.eligibleSeatIndices();
    if (!this.canDeal(eligible)) return false;
    // Reserve room for the next event before taking blinds. One hand at a time per room.
    if (this.storage) {
      try {
        if (outboxFull(this.storage)) {
          pruneDelivered(this.storage, this.now());
          pruneForCapacity(this.storage);
          if (outboxFull(this.storage)) {
            this.settlement.halt('outbox_full');
            return false;
          }
        }
      } catch (err) {
        this.logger.error('[outbox] capacity check failed', err);
        this.settlement.halt('storage_error');
        return false;
      }
    }
    this.clearAutoStartTimer();
    this.clock.clear();

    this.setup.applyPendingBlinds();
    const cfg = this.state.config;
    const prevDealer = this.state.dealerSeatIndex;
    const dealer = eligible.find((i) => i > prevDealer) ?? eligible[0];
    const pos = computeBlindAndFirstActorSeats(eligible, dealer);

    this.handCounter += 1;
    const handId = `${this.handCounter}-${randomHex(this.storage ? 16 : 3)}`;
    const deck = [...this.deckFactory()];
    const hand: HandState = {
      handId,
      startedAt: this.now(),
      deck,
      dealerSeat: dealer,
      sbSeat: pos.sbSeat,
      bbSeat: pos.bbSeat,
      smallBlind: cfg.smallBlind,
      bigBlind: cfg.bigBlind,
      starts: new Map(), who: new Map(), awards: [],
      contrib: new Map(),
      names: new Map(),
      toAct: new Set(),
      raiseLocked: new Set(),
      lastFullRaiseSize: cfg.bigBlind,
      actions: [],
      sawFlop: false,
      phase: 'betting',
      reachedShowdown: false,
      raisesThisStreet: 0,
      preflopAggressor: null,
    };
    this.hand = hand;

    for (const seat of this.state.seats) {
      if (!seat) continue;
      const meta = this.players.get(seat.playerId)!;
      seat.currentBet = 0;
      seat.totalCommitted = 0;
      seat.serverHoleCards = null;
      seat.shownCardIndices = undefined;
      seat.revealSeq = undefined;
      seat.lastActionLabel = undefined;
      if (meta.comp) {
        meta.comp.actedThisHand = false;
        meta.comp.hadTurnThisHand = false;
        meta.comp.hadTimeoutThisHand = false;
      }
      if (eligible.includes(seat.seatIndex)) {
        seat.status = 'active';
        seat.serverHoleCards = [];
        hand.starts.set(seat.playerId, { startChips: seat.stack, visitId: meta.visitId });
        hand.who.set(seat.playerId, { ai: meta.isBot, joinedMs: meta.joinedMs ?? hand.startedAt });
        hand.contrib.set(seat.playerId, { playerId: seat.playerId, seatIndex: seat.seatIndex, committed: 0, folded: false });
        hand.names.set(seat.playerId, seat.name);
      } else {
        seat.status = this.idleStatus(seat, meta);
      }
    }

    // Deal two rounds, starting left of the button.
    const order = this.clockwiseFrom((dealer + 1) % cfg.maxSeats).filter((i) => eligible.includes(i));
    for (let round = 0; round < 2; round++) {
      for (const i of order) this.state.seats[i]!.serverHoleCards!.push(this.drawCard());
    }

    Object.assign(this.state, {
      handId,
      street: 'preflop' as Street,
      board: [],
      sidePots: [],
      dealerSeatIndex: dealer,
      sbSeatIndex: pos.sbSeat,
      bbSeatIndex: pos.bbSeat,
      activeSeatIndex: null,
      turnDeadlineTs: null,
      currentHighBet: cfg.bigBlind,
      minRaiseTo: cfg.bigBlind * 2,
      rabbitHuntCards: [],
      uncalledReturn: null,
      canDealerRevealRemainingBoard: false,
      nextHandAt: null,
      showWindowHandId: null,
      deck,
    });

    for (const id of hand.contrib.keys()) {
      const p = this.players.get(id)?.profile;
      if (p && ++p.hands === 1) this.botSocial.react(id, 'joined');
    }
    this.postBlind(pos.sbSeat, cfg.smallBlind, 'SB');
    this.postBlind(pos.bbSeat, cfg.bigBlind, 'BB');
    this.state.potTotal = this.committedTotal();
    hand.toAct = new Set(this.betting.ableSeatIndices());
    this.betting.continue(pos.preflopFirstSeat, true);
    return true;
  }

  private drawCard(): CardCode {
    const card = this.hand!.deck.shift();
    if (!card) throw new Error('Deck exhausted');
    return card;
  }

  private postBlind(seatIndex: number, amount: number, label: string): void {
    const seat = this.state.seats[seatIndex]!;
    const pay = Math.min(amount, seat.stack);
    this.betting.commitChips(seat, pay);
    seat.lastActionLabel = `${label} ${pay}`;
    if (seat.stack === 0) seat.status = 'allin';
  }

  dealNextStreet(): void {
    const hand = this.hand!;
    this.drawCard(); // burn
    switch (this.state.street) {
      case 'preflop':
        this.state.board = [...this.state.board, this.drawCard(), this.drawCard(), this.drawCard()];
        this.state.street = 'flop';
        hand.sawFlop = true;
        break;
      case 'flop':
        this.state.board = [...this.state.board, this.drawCard()];
        this.state.street = 'turn';
        break;
      case 'turn':
        this.state.board = [...this.state.board, this.drawCard()];
        this.state.street = 'river';
        break;
      default:
        throw new Error(`Cannot deal after ${this.state.street}`);
    }
    this.state.actionSeq += 1;
  }

  /** Betting is closed (all-in): table the live hands and run the board out street by street. */
  startRunout(): void {
    const hand = this.hand!;
    hand.phase = 'runout';
    hand.publicBoardAtLock = [...this.state.board];
    for (const c of this.liveContribs()) {
      const seat = this.state.seats[c.seatIndex];
      if (seat && seat.playerId === c.playerId) {
        seat.shownCardIndices = [0, 1];
        seat.revealSeq = (seat.revealSeq ?? 0) + 1;
      }
    }
    this.scheduleRunoutStep();
  }

  private scheduleRunoutStep(): void {
    const hand = this.hand!;
    if (this.state.street === 'river') {
      this.handEnd.showdown();
      return;
    }
    const handId = hand.handId;
    this.clock.schedule(this.timings.runoutStepMs, () => {
      if (this.hand?.handId !== handId || this.hand.phase !== 'runout') return;
      this.dealNextStreet();
      this.scheduleRunoutStep();
      this.broadcastState();
    });
  }

  /* ------------------------------------- show / muck -------------------------------------- */

  /* ------------------------------------- rabbit hunt -------------------------------------- */

  /* ------------------------------------- competitive -------------------------------------- */

  isCompetitive(): boolean {
    return this.state.config.mode === 'competitive' && Boolean(this.state.config.competitiveTierId);
  }

  competitiveTier(): CompetitiveTier | null {
    const id = this.state.config.competitiveTierId;
    return this.state.config.mode === 'competitive' && id ? getTier(id) : null;
  }

  /* ------------------------------ public tables (matchmaker) ------------------------------ */

  humanPresent(): boolean {
    if (this.isPublic()) return this.hasAudience();
    return [...this.players.values()].some(p => !p.isBot && p.seatIndex !== null && p.connIds.size > 0 && !p.leavePending);
  }

  /* ---------------------------------------- helpers --------------------------------------- */

  seatOf(meta: PlayerMeta): ServerSeatState | null {
    if (meta.seatIndex === null) return null;
    const seat = this.state.seats[meta.seatIndex];
    return seat && seat.playerId === meta.playerId ? seat : null;
  }

  /** Dealt into the current hand (any phase, folded or not). */
  isParticipant(seat: ServerSeatState): boolean {
    return Boolean(this.hand && this.hand.contrib.has(seat.playerId));
  }

  isLive(seat: ServerSeatState): boolean {
    const c = this.hand?.contrib.get(seat.playerId);
    return Boolean(c && !c.folded);
  }

  idleStatus(seat: ServerSeatState, meta: PlayerMeta): ServerSeatState['status'] {
    if (!seat.isConnected) return 'away';
    if (this.isPublic() && this.hand && !this.isParticipant(seat)) return 'sitting_out';
    if (meta.sitOutRequested || seat.stack + meta.pendingStackGrant <= 0) return 'sitting_out';
    return 'active';
  }

  liveContribs(): PotContribution[] {
    return this.hand ? [...this.hand.contrib.values()].filter((c) => !c.folded) : [];
  }

  committedTotal(): number {
    let sum = 0;
    if (this.hand) for (const c of this.hand.contrib.values()) sum += c.committed;
    return sum;
  }

  clockwiseFrom(start: number): number[] {
    const n = this.state.config.maxSeats;
    return Array.from({ length: n }, (_, k) => (start + k) % n);
  }

  /** Ledger and connection flags are derived right before each broadcast. */
  private refreshDerivedState(): void {
    const handLive = Boolean(this.hand && this.hand.phase !== 'complete');
    const rows: Array<{ order: number; entry: LedgerEntry }> = [];
    const push = (
      playerId: string,
      name: string,
      totalBuyIn: number,
      rebuyCount: number,
      currentStack: number,
      isBot: boolean
    ) => {
      if (totalBuyIn === 0) return;
      const entry: LedgerEntry = { playerId, name, totalBuyIn, rebuyCount, currentStack, netProfit: currentStack - totalBuyIn };
      if (isBot) entry.isBot = true;
      rows.push({ order: this.seating.ledgerOrder.get(playerId) ?? Number.MAX_SAFE_INTEGER, entry });
    };
    for (const meta of this.players.values()) {
      const seat = this.seatOf(meta);
      if (!seat) continue;
      seat.isConnected = meta.isBot || meta.connIds.size > 0;
      const currentStack = seat.stack + meta.pendingStackGrant + (handLive ? seat.totalCommitted : 0);
      push(meta.playerId, meta.name, meta.totalBuyIn, meta.rebuyCount, currentStack, meta.isBot);
      if (meta.comp) seat.competitive = this.competitive.publicState(meta, currentStack);
    }
    for (const d of this.seating.departed.values()) push(d.playerId, d.name, d.totalBuyIn, d.rebuyCount, d.cashedOut, d.isBot);
    rows.sort((x, y) => x.order - y.order);
    this.state.ledger = rows.map((r) => r.entry);
    if (this.isCompetitive()) {
      for (const entry of this.state.ledger) if (entry.isBot) entry.isSimulatedOpponent = true;
    }
  }

  clearAutoStartTimer(): void {
    if (this.autoStartTimer) clearTimeout(this.autoStartTimer);
    this.autoStartTimer = null;
  }
}
