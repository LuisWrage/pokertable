import emojiConfig from '../src/config/emojis.json';
import {
  buildSidePots,
  computeBlindAndFirstActorSeats,
  createShuffledDeck,
  distributeShowdownPots,
  evaluateHand,
  evaluateRaiseLegality,
  isActionIdempotentValid,
  sanitizeStateForPlayer,
  type PayoutResult,
  type PotContribution,
  type ServerSeatState,
  type ServerTableState,
  type SidePot,
} from '../src/engine/pokerEngine';
import { createCasualEconomyAdapter } from '../src/engine/economyHooks';
import type {
  CardCode,
  ClientMessage,
  HandLogEntry,
  LedgerEntry,
  PlayerActionType,
  PublicTableState,
  RoomConfig,
  ServerMessage,
  Street,
} from '../src/types/protocol';
import type { CompletedHandRecord, EconomyAdapter, HandActionRecord, RakeResult } from '../src/types/economy';
import { parseClientMessage } from './clientMessages';
import {
  buildRoomConfig,
  hashPassword,
  normalizePassword,
  parseSetupFromQuery,
  randomHex,
  safeEqual,
  type RoomSetupInput,
} from './roomConfig';

/* ------------------------------------------------------------------------------------------ */
/* Public types                                                                                */
/* ------------------------------------------------------------------------------------------ */

export interface TableTimings {
  /** Show One / Show Both / Muck window after a hand won without showdown. */
  showWindowMs: number;
  /** How long the showdown result stays on the table before the next hand. */
  showdownHoldMs: number;
  /** Delay between streets when an all-in board is run out. */
  runoutStepMs: number;
  /** Delay before auto-dealing once enough players are ready (after the host started the game). */
  autoStartDelayMs: number;
  /** Emoji rate limit per player. */
  emojiCooldownMs: number;
}

export const DEFAULT_TIMINGS: TableTimings = {
  showWindowMs: 4000,
  showdownHoldMs: 5000,
  runoutStepMs: 1200,
  autoStartDelayMs: 2500,
  emojiCooldownMs: 1500,
};

export interface TableTransport {
  /** Deliver one server message to one connection. */
  send(connId: string, msg: ServerMessage): void;
}

export interface PokerTableOptions {
  roomCode: string;
  transport: TableTransport;
  /** Build 1: createCasualEconomyAdapter(). Phase 2 swaps the adapter, not the table. */
  economy?: EconomyAdapter;
  timings?: Partial<TableTimings>;
  /** Injectable for deterministic tests. Defaults to the crypto Fisher-Yates shuffle. */
  deckFactory?: () => CardCode[];
  now?: () => number;
  logger?: Pick<Console, 'error'>;
}

/** Room summary served over HTTP GET (lobby preview, password prompt). Contains no secrets. */
export interface RoomInfo {
  roomCode: string;
  configured: boolean;
  hasPassword: boolean;
  mode: RoomConfig['mode'];
  maxSeats: number;
  seatsTaken: number;
  smallBlind: number;
  bigBlind: number;
  startingStack: number;
  turnTimerSec: number;
  handInProgress: boolean;
}

/* ------------------------------------------------------------------------------------------ */
/* Internal types                                                                              */
/* ------------------------------------------------------------------------------------------ */

type BettingStreet = Exclude<Street, 'waiting' | 'showdown'>;
type ActionSource = 'player' | 'timeout' | 'auto';

interface ConnInfo {
  playerId: string | null;
}

interface PlayerMeta {
  playerId: string;
  seatToken: string;
  name: string;
  seatIndex: number | null;
  connIds: Set<string>;
  /** Voluntary or host-forced sit-out (effective from the next hand). */
  sitOutRequested: boolean;
  /** Host forced sit-out during a live hand: fold as soon as it's this player's turn. */
  autoFoldPending: boolean;
  /** Approved rebuy chips that arrive after the current hand (never mid-hand). */
  pendingStackGrant: number;
  lastEmojiTs: number;
  totalBuyIn: number;
  rebuyCount: number;
  /** Stack at the time the player left / was kicked (frozen ledger value). */
  cashedOut: number | null;
  kicked: boolean;
}

interface HandState {
  handId: string;
  startedAt: number;
  deck: CardCode[];
  dealerSeat: number;
  sbSeat: number;
  bbSeat: number;
  smallBlind: number;
  bigBlind: number;
  /** Everyone dealt in, keyed by playerId — survives a player leaving mid-hand. */
  contrib: Map<string, PotContribution>;
  names: Map<string, string>;
  /** Seats that still owe an action in the current betting round. */
  toAct: Set<number>;
  /** Seats that may only call/fold (they acted and then faced a short all-in only). */
  raiseLocked: Set<number>;
  lastFullRaiseSize: number;
  actions: HandActionRecord[];
  sawFlop: boolean;
  phase: 'betting' | 'runout' | 'complete';
  reachedShowdown: boolean;
}

interface ActionError {
  code: string;
  message: string;
}

const EMOJI_IDS = new Set<string>((emojiConfig as Array<{ id: string }>).map((e) => e.id));
const MAX_NAME_LENGTH = 18;

function sanitizeName(raw: string): string {
  // Strip control chars, collapse whitespace, cap length.
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME_LENGTH);
}

function newPlayerId(): string {
  return typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `p-${randomHex(16)}`;
}

/* ------------------------------------------------------------------------------------------ */
/* PokerTable — transport-agnostic, server-authoritative room core                             */
/* ------------------------------------------------------------------------------------------ */

export class PokerTable {
  readonly roomCode: string;
  private readonly economy: EconomyAdapter;
  private readonly transport: TableTransport;
  private readonly timings: TableTimings;
  private readonly deckFactory: () => CardCode[];
  private readonly now: () => number;
  private readonly logger: Pick<Console, 'error'>;

  private state: ServerTableState;
  private passwordHash: string | null = null;
  private explicitlyConfigured = false;
  private creatorConnId: string | null = null;
  private hostPlayerId: string | null = null;
  private readonly conns = new Map<string, ConnInfo>();
  private readonly players = new Map<string, PlayerMeta>();
  private readonly reservedSeats = new Set<number>();
  private hand: HandState | null = null;
  private handCounter = 0;
  private autoDeal = false;
  private pendingBlinds: { smallBlind: number; bigBlind: number } | null = null;

  private turnTimer: ReturnType<typeof setTimeout> | null = null;
  private phaseTimer: ReturnType<typeof setTimeout> | null = null;
  private autoStartTimer: ReturnType<typeof setTimeout> | null = null;
  private queue: Promise<void> = Promise.resolve();

  constructor(opts: PokerTableOptions) {
    this.roomCode = opts.roomCode;
    this.transport = opts.transport;
    this.economy = opts.economy ?? createCasualEconomyAdapter();
    this.timings = { ...DEFAULT_TIMINGS, ...opts.timings };
    this.deckFactory = opts.deckFactory ?? createShuffledDeck;
    this.now = opts.now ?? (() => Date.now());
    this.logger = opts.logger ?? console;
    this.state = this.createInitialState(buildRoomConfig(this.roomCode, null));
  }

  /* ---------------------------------- public entry points --------------------------------- */

  /** A WebSocket connected. `params` = URL query (create params and/or pid+token reconnect). */
  connect(connId: string, params: Record<string, string | undefined> = {}): Promise<void> {
    return this.enqueue(async () => {
      this.conns.set(connId, { playerId: null });

      const setup = parseSetupFromQuery(params);
      if (setup && (await this.applySetup(setup))) {
        this.creatorConnId = connId;
      }

      const pid = params.pid ?? params.playerId;
      const token = params.token ?? params.seatToken;
      if (pid && token) {
        const meta = this.players.get(pid);
        if (meta && !meta.kicked && meta.seatIndex !== null && safeEqual(meta.seatToken, token)) {
          this.bindConnection(connId, meta);
          this.send(connId, { type: 'session:auth', playerId: meta.playerId, seatToken: meta.seatToken });
        } else if (!meta || meta.kicked) {
          this.sendError(connId, 'SESSION_EXPIRED', 'Deine Sitzung ist abgelaufen — bitte setz dich neu hin.');
        } else if (meta.seatIndex !== null) {
          this.sendError(connId, 'INVALID_SEAT_TOKEN', 'Ungültiger Sitz-Schlüssel.');
        }
      }
      this.broadcastState();
    });
  }

  /** A WebSocket closed or errored. */
  disconnect(connId: string): Promise<void> {
    return this.enqueue(() => {
      const info = this.conns.get(connId);
      this.conns.delete(connId);
      if (this.creatorConnId === connId) this.creatorConnId = null;
      if (info?.playerId) {
        const meta = this.players.get(info.playerId);
        if (meta) {
          meta.connIds.delete(connId);
          if (meta.connIds.size === 0) this.onPlayerWentAway(meta);
        }
      }
      this.ensureHost();
      this.broadcastState();
    });
  }

  /** Raw inbound frame from a WebSocket. */
  handleRaw(connId: string, raw: unknown): Promise<void> {
    const parsed = parseClientMessage(raw);
    if (!parsed.ok) {
      this.sendError(connId, parsed.code, parsed.message);
      return Promise.resolve();
    }
    return this.handleMessage(connId, parsed.msg);
  }

  /** Structurally validated client message. */
  handleMessage(connId: string, msg: ClientMessage): Promise<void> {
    return this.enqueue(() => this.dispatch(connId, msg));
  }

  /** HTTP POST setup. Returns false if the room is already configured / occupied. */
  configure(setup: RoomSetupInput): Promise<boolean> {
    let ok = false;
    return this.enqueue(async () => {
      ok = await this.applySetup(setup);
      if (ok) this.broadcastState();
    }).then(() => ok);
  }

  getRoomInfo(): RoomInfo {
    const c = this.state.config;
    return {
      roomCode: this.roomCode,
      configured: this.explicitlyConfigured,
      hasPassword: this.passwordHash !== null,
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

  dispose(): void {
    this.clearTurnTimer();
    this.clearPhaseTimer();
    this.clearAutoStartTimer();
  }

  /* --------------------------------------- plumbing --------------------------------------- */

  private enqueue(fn: () => void | Promise<void>): Promise<void> {
    const run = this.queue.then(fn).catch((err: unknown) => {
      this.logger.error('[pokerTable] task failed', err);
    });
    this.queue = run;
    return run;
  }

  private send(connId: string, msg: ServerMessage): void {
    try {
      this.transport.send(connId, msg);
    } catch (err) {
      this.logger.error('[pokerTable] send failed', err);
    }
  }

  private sendError(connId: string, code: string, message: string): void {
    this.send(connId, { type: 'error', code, message });
  }

  private broadcastState(): void {
    this.refreshDerivedState();
    for (const [connId, info] of this.conns) {
      // ANTI-CHEAT: every connection only ever receives its own sanitized view.
      this.send(connId, { type: 'state:sync', state: sanitizeStateForPlayer(this.state, info.playerId) });
    }
  }

  private broadcast(msg: ServerMessage): void {
    for (const connId of this.conns.keys()) this.send(connId, msg);
  }

  private createInitialState(config: RoomConfig): ServerTableState {
    return {
      roomCode: this.roomCode,
      config,
      isPaused: false,
      handId: '',
      actionSeq: 0,
      street: 'waiting',
      board: [],
      potTotal: 0,
      sidePots: [],
      dealerSeatIndex: -1,
      sbSeatIndex: -1,
      bbSeatIndex: -1,
      activeSeatIndex: null,
      turnDeadlineTs: null,
      currentHighBet: 0,
      minRaiseTo: 0,
      seats: Array.from({ length: config.maxSeats }, () => null),
      ledger: [],
      lastHandLog: null,
      pendingRebuys: [],
      deck: [],
    };
  }

  private async applySetup(setup: RoomSetupInput): Promise<boolean> {
    if (this.explicitlyConfigured) return false;
    if (this.state.seats.some(Boolean) || this.reservedSeats.size > 0 || this.hand) return false;
    const config = buildRoomConfig(this.roomCode, setup);
    const pw = normalizePassword(setup.password);
    this.passwordHash = pw ? await hashPassword(this.roomCode, pw) : null;
    this.state.config = config;
    this.state.seats = Array.from({ length: config.maxSeats }, () => null);
    this.explicitlyConfigured = true;
    return true;
  }

  /* ------------------------------------- dispatching -------------------------------------- */

  private async dispatch(connId: string, msg: ClientMessage): Promise<void> {
    const conn = this.conns.get(connId);
    if (!conn) return; // connection already gone
    const meta = conn.playerId ? this.players.get(conn.playerId) ?? null : null;
    const seated = meta && meta.seatIndex !== null ? meta : null;

    if (msg.type === 'seat:join') {
      await this.handleJoin(connId, conn, msg);
      return;
    }
    if (!seated) {
      this.sendError(connId, 'NOT_SEATED', 'Du sitzt nicht am Tisch.');
      return;
    }
    if (msg.type.startsWith('admin:') && seated.playerId !== this.hostPlayerId) {
      this.sendError(connId, 'NOT_HOST', 'Nur der Gastgeber darf das.');
      return;
    }

    switch (msg.type) {
      case 'seat:leave':
        await this.handleLeave(seated);
        break;
      case 'seat:sitOut':
        this.handleSitOut(connId, seated, msg.sittingOut);
        break;
      case 'game:action':
        this.handleAction(connId, seated, msg);
        break;
      case 'game:showCards':
        this.handleShowCards(connId, seated, msg);
        break;
      case 'game:requestRebuy':
        this.handleRequestRebuy(connId, seated, msg.amount);
        break;
      case 'emoji:send':
        this.handleEmoji(connId, seated, msg.emojiId);
        return; // emoji does not change table state
      case 'admin:pause':
        this.handlePause(msg.paused);
        break;
      case 'admin:approveRebuy':
        await this.handleApproveRebuy(connId, msg.playerId, msg.approved);
        break;
      case 'admin:updateBlinds':
        this.handleUpdateBlinds(connId, msg.smallBlind, msg.bigBlind);
        break;
      case 'admin:forceSitOut':
        this.handleForceSitOut(connId, msg.playerId);
        break;
      case 'admin:kick':
        await this.handleKick(connId, seated, msg.playerId);
        break;
      case 'admin:startHand':
        this.handleStartHand(connId);
        break;
    }
    this.broadcastState();
  }

  /* ------------------------------------ seats & sessions ---------------------------------- */

  private async handleJoin(connId: string, conn: ConnInfo, msg: Extract<ClientMessage, { type: 'seat:join' }>) {
    // 1) Reconnect / identity reuse via playerId + seatToken.
    let reuse: PlayerMeta | null = null;
    if (msg.playerId && msg.seatToken) {
      const known = this.players.get(msg.playerId);
      if (known && !known.kicked && safeEqual(known.seatToken, msg.seatToken)) {
        if (known.seatIndex !== null) {
          const bound = conn.playerId ? this.players.get(conn.playerId) : null;
          if (bound && bound.seatIndex !== null && bound !== known) {
            this.sendError(connId, 'ALREADY_SEATED', 'Diese Verbindung sitzt bereits am Tisch.');
            return;
          }
          this.bindConnection(connId, known);
          this.send(connId, { type: 'session:auth', playerId: known.playerId, seatToken: known.seatToken });
          this.broadcastState();
          return;
        }
        reuse = known; // left earlier — same identity, ledger continues
      }
      // Unknown / wrong token: ignore the claimed id and treat as a fresh player.
    }

    const bound = conn.playerId ? this.players.get(conn.playerId) ?? null : null;
    if (bound && bound.seatIndex !== null) {
      this.sendError(connId, 'ALREADY_SEATED', 'Du sitzt bereits am Tisch.');
      return;
    }
    if (!reuse && bound && !bound.kicked) reuse = bound;

    const seatIndex = msg.seatIndex;
    if (seatIndex < 0 || seatIndex >= this.state.config.maxSeats) {
      this.sendError(connId, 'INVALID_SEAT', 'Diesen Platz gibt es nicht.');
      return;
    }
    const name = sanitizeName(msg.name);
    if (!name) {
      this.sendError(connId, 'INVALID_NAME', 'Bitte gib einen Namen ein.');
      return;
    }
    if (this.state.seats[seatIndex] || this.reservedSeats.has(seatIndex)) {
      this.sendError(connId, 'SEAT_TAKEN', 'Dieser Platz ist schon besetzt.');
      return;
    }
    if (this.passwordHash && !reuse) {
      const pw = normalizePassword(msg.password);
      if (!pw) {
        this.sendError(connId, 'PASSWORD_REQUIRED', 'Dieser Tisch ist passwortgeschützt.');
        return;
      }
      if (!safeEqual(await hashPassword(this.roomCode, pw), this.passwordHash)) {
        this.sendError(connId, 'WRONG_PASSWORD', 'Falsches Passwort.');
        return;
      }
    }

    const playerId = reuse?.playerId ?? newPlayerId();
    this.reservedSeats.add(seatIndex);
    let granted = 0;
    try {
      const result = await this.economy.onPlayerBuyIn({
        playerId,
        roomCode: this.roomCode,
        requestedAmount: this.state.config.startingStack,
        tierId: this.state.config.tierId,
      });
      if (!result.approved || result.grantedStack <= 0) {
        this.sendError(connId, 'BUYIN_REJECTED', result.reason ?? 'Buy-In abgelehnt.');
        return;
      }
      granted = result.grantedStack;
    } finally {
      this.reservedSeats.delete(seatIndex);
    }
    if (!this.conns.has(connId)) return; // socket vanished during the buy-in

    const meta: PlayerMeta = reuse ?? {
      playerId,
      seatToken: randomHex(24),
      name,
      seatIndex: null,
      connIds: new Set(),
      sitOutRequested: false,
      autoFoldPending: false,
      pendingStackGrant: 0,
      lastEmojiTs: Number.NEGATIVE_INFINITY,
      totalBuyIn: 0,
      rebuyCount: 0,
      cashedOut: null,
      kicked: false,
    };
    meta.name = name;
    meta.seatIndex = seatIndex;
    meta.sitOutRequested = false;
    meta.autoFoldPending = false;
    meta.cashedOut = null;
    meta.totalBuyIn += granted;
    this.players.set(playerId, meta);

    const seat: ServerSeatState = {
      seatIndex,
      playerId,
      name,
      stack: granted,
      currentBet: 0,
      totalCommitted: 0,
      status: 'active',
      isHost: false,
      isConnected: true,
      hasCards: false,
      holeCards: null,
      serverHoleCards: null,
    };
    this.state.seats[seatIndex] = seat;
    this.bindConnection(connId, meta);
    this.send(connId, { type: 'session:auth', playerId, seatToken: meta.seatToken });
    this.ensureHost();
    this.scheduleAutoStart();
    this.broadcastState();
  }

  private bindConnection(connId: string, meta: PlayerMeta): void {
    const conn = this.conns.get(connId);
    if (!conn) return;
    if (conn.playerId && conn.playerId !== meta.playerId) {
      const prev = this.players.get(conn.playerId);
      prev?.connIds.delete(connId);
      if (prev && prev.connIds.size === 0) this.onPlayerWentAway(prev);
    }
    conn.playerId = meta.playerId;
    const wasAway = meta.connIds.size === 0;
    meta.connIds.add(connId);
    const seat = this.seatOf(meta);
    if (seat) {
      seat.isConnected = true;
      if (wasAway && !this.isParticipant(seat)) {
        seat.status = this.idleStatus(seat, meta);
        this.scheduleAutoStart();
      }
    }
    if (this.creatorConnId === connId) this.ensureHost();
  }

  private onPlayerWentAway(meta: PlayerMeta): void {
    const seat = this.seatOf(meta);
    if (!seat) return;
    seat.isConnected = false;
    // During a hand the hand-status (active/folded/allin) must stay intact — the turn timer
    // will check/fold for them and they can resume via playerId + seatToken.
    if (!this.isParticipant(seat)) seat.status = 'away';
  }

  private async handleLeave(meta: PlayerMeta): Promise<void> {
    const remaining = this.vacateSeat(meta);
    this.ensureHost();
    this.broadcastState();
    await this.cashOut(meta, remaining);
  }

  /** Removes the player from the seat (folding a live hand first). Returns chips to cash out. */
  private vacateSeat(meta: PlayerMeta): number {
    const seat = this.seatOf(meta);
    if (!seat) return 0;
    this.foldOutOfTurn(seat.seatIndex, 'auto');
    const remaining = seat.stack + meta.pendingStackGrant;
    meta.pendingStackGrant = 0;
    meta.cashedOut = remaining;
    meta.seatIndex = null;
    meta.autoFoldPending = false;
    this.state.seats[seat.seatIndex] = null;
    this.state.pendingRebuys = this.state.pendingRebuys.filter((r) => r.playerId !== meta.playerId);
    if (this.hostPlayerId === meta.playerId) this.hostPlayerId = null;
    return remaining;
  }

  private async cashOut(meta: PlayerMeta, remainingStack: number): Promise<void> {
    try {
      await this.economy.onPlayerCashOut({
        playerId: meta.playerId,
        roomCode: this.roomCode,
        remainingStack,
        tierId: this.state.config.tierId,
      });
    } catch (err) {
      this.logger.error('[pokerTable] onPlayerCashOut failed', err);
    }
  }

  private handleSitOut(connId: string, meta: PlayerMeta, sittingOut: boolean): void {
    const seat = this.seatOf(meta)!;
    meta.sitOutRequested = sittingOut;
    if (!sittingOut) meta.autoFoldPending = false;
    if (!this.isParticipant(seat)) seat.status = this.idleStatus(seat, meta);
    if (!sittingOut) {
      if (seat.stack + meta.pendingStackGrant <= 0) {
        this.sendError(connId, 'NO_CHIPS', 'Keine Chips mehr — frag einen Rebuy an.');
      }
      this.scheduleAutoStart();
    }
  }

  private ensureHost(): void {
    const seated = this.state.seats.filter((s): s is ServerSeatState => s !== null);
    let host = this.hostPlayerId ? seated.find((s) => s.playerId === this.hostPlayerId) ?? null : null;
    if (!host) {
      this.hostPlayerId = null;
      const creatorPid = this.creatorConnId ? this.conns.get(this.creatorConnId)?.playerId ?? null : null;
      const creatorSeat = creatorPid ? seated.find((s) => s.playerId === creatorPid) ?? null : null;
      if (creatorSeat) {
        host = creatorSeat;
      } else if (!this.creatorConnId) {
        // Creator gone (or room created implicitly): first seat clockwise becomes host.
        host = seated[0] ?? null;
      }
      if (host) {
        this.hostPlayerId = host.playerId;
        this.creatorConnId = null; // creator preference applies only to the first host assignment
      }
    }
    for (const s of seated) s.isHost = s.playerId === this.hostPlayerId;
  }

  /* ---------------------------------------- admin ----------------------------------------- */

  private handlePause(paused: boolean): void {
    if (this.state.isPaused === paused) return;
    this.state.isPaused = paused;
    if (paused) {
      this.clearTurnTimer();
      this.clearAutoStartTimer();
      this.state.turnDeadlineTs = null;
    } else {
      if (this.hand?.phase === 'betting' && this.state.activeSeatIndex !== null) this.startTurnTimer();
      this.scheduleAutoStart();
    }
  }

  private handleStartHand(connId: string): void {
    if (this.hand) {
      this.sendError(connId, 'HAND_IN_PROGRESS', 'Es läuft bereits eine Hand.');
      return;
    }
    if (this.state.isPaused) {
      this.sendError(connId, 'PAUSED', 'Der Tisch ist pausiert.');
      return;
    }
    this.autoDeal = true;
    if (!this.tryStartHand()) {
      this.sendError(connId, 'NOT_ENOUGH_PLAYERS', 'Mindestens zwei spielbereite Spieler nötig.');
    }
  }

  private handleUpdateBlinds(connId: string, smallBlind: number, bigBlind: number): void {
    if (smallBlind < 1 || bigBlind < smallBlind || bigBlind > 2_000_000) {
      this.sendError(connId, 'INVALID_BLINDS', 'Ungültige Blinds (SB ≥ 1, BB ≥ SB).');
      return;
    }
    if (this.hand) {
      this.pendingBlinds = { smallBlind, bigBlind }; // takes effect with the next hand
    } else {
      this.pendingBlinds = null;
      this.state.config = { ...this.state.config, smallBlind, bigBlind };
    }
  }

  private handleForceSitOut(connId: string, playerId: string): void {
    const meta = this.players.get(playerId);
    const seat = meta ? this.seatOf(meta) : null;
    if (!meta || !seat) {
      this.sendError(connId, 'UNKNOWN_PLAYER', 'Spieler nicht am Tisch.');
      return;
    }
    meta.sitOutRequested = true;
    if (this.isLive(seat) && this.hand?.phase === 'betting') {
      if (this.state.activeSeatIndex === seat.seatIndex) {
        this.applyAction(seat.seatIndex, 'fold', undefined, 'auto');
      } else if (seat.status === 'active') {
        meta.autoFoldPending = true;
      }
    } else if (!this.isParticipant(seat)) {
      seat.status = this.idleStatus(seat, meta);
    }
  }

  private async handleKick(connId: string, host: PlayerMeta, playerId: string): Promise<void> {
    const meta = this.players.get(playerId);
    if (!meta || meta.seatIndex === null) {
      this.sendError(connId, 'UNKNOWN_PLAYER', 'Spieler nicht am Tisch.');
      return;
    }
    if (meta === host) {
      this.sendError(connId, 'CANNOT_KICK_SELF', 'Du kannst dich nicht selbst entfernen.');
      return;
    }
    const remaining = this.vacateSeat(meta);
    meta.kicked = true;
    meta.seatToken = ''; // invalidate reconnect
    for (const cid of meta.connIds) {
      this.sendError(cid, 'KICKED', 'Du wurdest vom Gastgeber vom Tisch entfernt.');
      const c = this.conns.get(cid);
      if (c) c.playerId = null; // stays connected as spectator only
    }
    meta.connIds.clear();
    this.ensureHost();
    this.broadcastState();
    await this.cashOut(meta, remaining);
  }

  /* ---------------------------------------- rebuys ---------------------------------------- */

  private handleRequestRebuy(connId: string, meta: PlayerMeta, amount: number): void {
    const max = this.state.config.startingStack * 10;
    if (amount < 1 || amount > max) {
      this.sendError(connId, 'INVALID_AMOUNT', `Rebuy muss zwischen 1 und ${max} liegen.`);
      return;
    }
    const rest = this.state.pendingRebuys.filter((r) => r.playerId !== meta.playerId);
    this.state.pendingRebuys = [...rest, { playerId: meta.playerId, name: meta.name, amount }];
  }

  private async handleApproveRebuy(connId: string, playerId: string, approved: boolean): Promise<void> {
    const req = this.state.pendingRebuys.find((r) => r.playerId === playerId);
    if (!req) {
      this.sendError(connId, 'NO_PENDING_REBUY', 'Keine offene Rebuy-Anfrage.');
      return;
    }
    this.state.pendingRebuys = this.state.pendingRebuys.filter((r) => r !== req);
    const meta = this.players.get(playerId);
    if (!approved || !meta || meta.seatIndex === null) return;

    const result = await this.economy.onPlayerBuyIn({
      playerId,
      roomCode: this.roomCode,
      requestedAmount: req.amount,
      tierId: this.state.config.tierId,
    });
    if (!result.approved || result.grantedStack <= 0) {
      this.sendError(connId, 'BUYIN_REJECTED', result.reason ?? 'Rebuy abgelehnt.');
      return;
    }
    const seat = this.seatOf(meta);
    if (!seat) return; // left while the economy call was pending
    meta.totalBuyIn += result.grantedStack;
    meta.rebuyCount += 1;
    if (this.isParticipant(seat) && this.hand?.phase !== 'complete') {
      meta.pendingStackGrant += result.grantedStack; // never add chips to a live hand
    } else {
      seat.stack += result.grantedStack;
      if (!this.isParticipant(seat)) seat.status = this.idleStatus(seat, meta);
      this.scheduleAutoStart();
    }
  }

  /* ---------------------------------------- emojis ---------------------------------------- */

  private handleEmoji(connId: string, meta: PlayerMeta, emojiId: string): void {
    if (!EMOJI_IDS.has(emojiId)) {
      this.sendError(connId, 'UNKNOWN_EMOJI', 'Unbekannter Sticker.');
      return;
    }
    const ts = this.now();
    if (ts - meta.lastEmojiTs < this.timings.emojiCooldownMs) {
      this.sendError(connId, 'RATE_LIMITED', 'Nicht so schnell mit den Stickern.');
      return;
    }
    meta.lastEmojiTs = ts;
    this.broadcast({ type: 'emoji:broadcast', seatIndex: meta.seatIndex!, playerId: meta.playerId, emojiId, ts });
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

  private scheduleAutoStart(): void {
    if (!this.autoDeal || this.hand || this.state.isPaused || this.autoStartTimer) return;
    if (this.eligibleSeatIndices().length < 2) return;
    this.autoStartTimer = setTimeout(() => {
      void this.enqueue(() => {
        this.autoStartTimer = null;
        if (this.tryStartHand()) this.broadcastState();
      });
    }, this.timings.autoStartDelayMs);
  }

  private tryStartHand(): boolean {
    if (this.hand || this.state.isPaused) return false;
    const eligible = this.eligibleSeatIndices();
    if (eligible.length < 2) return false;
    this.clearAutoStartTimer();
    this.clearPhaseTimer();

    if (this.pendingBlinds) {
      this.state.config = { ...this.state.config, ...this.pendingBlinds };
      this.pendingBlinds = null;
    }
    const cfg = this.state.config;
    const prevDealer = this.state.dealerSeatIndex;
    const dealer = eligible.find((i) => i > prevDealer) ?? eligible[0];
    const pos = computeBlindAndFirstActorSeats(eligible, dealer);

    this.handCounter += 1;
    const handId = `${this.handCounter}-${randomHex(3)}`;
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
      contrib: new Map(),
      names: new Map(),
      toAct: new Set(),
      raiseLocked: new Set(),
      lastFullRaiseSize: cfg.bigBlind,
      actions: [],
      sawFlop: false,
      phase: 'betting',
      reachedShowdown: false,
    };
    this.hand = hand;

    for (const seat of this.state.seats) {
      if (!seat) continue;
      const meta = this.players.get(seat.playerId)!;
      seat.currentBet = 0;
      seat.totalCommitted = 0;
      seat.serverHoleCards = null;
      seat.shownCardIndices = undefined;
      seat.lastActionLabel = undefined;
      if (eligible.includes(seat.seatIndex)) {
        seat.status = 'active';
        seat.serverHoleCards = [];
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
      deck,
    });

    this.postBlind(pos.sbSeat, cfg.smallBlind, 'SB');
    this.postBlind(pos.bbSeat, cfg.bigBlind, 'BB');
    this.state.potTotal = this.committedTotal();
    hand.toAct = new Set(this.ableSeatIndices());
    this.continueBetting(pos.preflopFirstSeat, true);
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
    this.commitChips(seat, pay);
    seat.lastActionLabel = `${label} ${pay}`;
    if (seat.stack === 0) seat.status = 'allin';
  }

  private commitChips(seat: ServerSeatState, pay: number): void {
    if (pay <= 0) return;
    seat.stack -= pay;
    seat.currentBet += pay;
    seat.totalCommitted += pay;
    const c = this.hand!.contrib.get(seat.playerId)!;
    c.committed += pay;
  }

  /** After any action: end the hand, end the round, or hand the turn to the next player. */
  private continueBetting(fromSeat: number, inclusive: boolean): void {
    if (this.liveContribs().length <= 1) {
      this.endHandByFold();
      return;
    }
    if (this.isRoundComplete()) {
      this.endBettingRound();
      return;
    }
    const next = this.nextToAct(fromSeat, inclusive);
    if (next === null) {
      this.endBettingRound();
      return;
    }
    this.setTurn(next);
  }

  private nextToAct(fromSeat: number, inclusive: boolean): number | null {
    const toAct = this.hand!.toAct;
    const start = inclusive ? fromSeat : (fromSeat + 1) % this.state.config.maxSeats;
    for (const i of this.clockwiseFrom(start)) if (toAct.has(i)) return i;
    return null;
  }

  private isRoundComplete(): boolean {
    const hand = this.hand!;
    const able = this.ableSeatIndices();
    for (const i of [...hand.toAct]) if (!able.includes(i)) hand.toAct.delete(i);
    if (hand.toAct.size === 0) return true;
    if (able.length === 1) {
      // Lone player with chips behind vs. all-ins: nothing to decide once the bet is matched.
      const s = this.state.seats[able[0]]!;
      if (s.currentBet >= this.state.currentHighBet) return true;
    }
    return false;
  }

  private setTurn(seatIndex: number): void {
    this.clearTurnTimer();
    this.state.activeSeatIndex = seatIndex;
    this.state.actionSeq += 1;
    this.state.turnDeadlineTs = null;
    const seat = this.state.seats[seatIndex]!;
    const meta = this.players.get(seat.playerId);
    if (meta?.autoFoldPending) {
      this.applyAction(seatIndex, 'fold', undefined, 'auto');
      return;
    }
    if (!this.state.isPaused) this.startTurnTimer();
  }

  private startTurnTimer(): void {
    this.clearTurnTimer();
    const ms = this.state.config.turnTimerSec * 1000;
    this.state.turnDeadlineTs = this.now() + ms;
    const handId = this.state.handId;
    const seq = this.state.actionSeq;
    this.turnTimer = setTimeout(() => {
      void this.enqueue(() => this.onTurnTimeout(handId, seq));
    }, ms);
  }

  private onTurnTimeout(handId: string, seq: number): void {
    this.turnTimer = null;
    const hand = this.hand;
    if (!hand || hand.handId !== handId || hand.phase !== 'betting') return;
    if (this.state.actionSeq !== seq || this.state.isPaused) return;
    const seatIndex = this.state.activeSeatIndex;
    if (seatIndex === null) return;
    const seat = this.state.seats[seatIndex]!;
    const canCheck = seat.currentBet >= this.state.currentHighBet;
    this.applyAction(seatIndex, canCheck ? 'check' : 'fold', undefined, 'timeout');
    this.broadcastState();
  }

  private handleAction(connId: string, meta: PlayerMeta, msg: Extract<ClientMessage, { type: 'game:action' }>): void {
    const hand = this.hand;
    if (!hand || hand.phase !== 'betting') {
      this.sendError(connId, 'NO_ACTIVE_HAND', 'Gerade ist keine Aktion möglich.');
      return;
    }
    // Idempotency guard: drops double clicks, retries and stale UI actions.
    if (!isActionIdempotentValid(this.state.handId, this.state.actionSeq, msg.handId, msg.actionSeq)) {
      this.sendError(connId, 'STALE_ACTION', 'Aktion veraltet oder doppelt — ignoriert.');
      return;
    }
    if (this.state.isPaused) {
      this.sendError(connId, 'PAUSED', 'Der Tisch ist pausiert.');
      return;
    }
    if (meta.seatIndex === null || meta.seatIndex !== this.state.activeSeatIndex) {
      this.sendError(connId, 'NOT_YOUR_TURN', 'Du bist nicht am Zug.');
      return;
    }
    const err = this.applyAction(meta.seatIndex, msg.action, msg.amount, 'player');
    if (err) this.sendError(connId, err.code, err.message);
  }

  /** Validates and applies one action of the active seat. Returns an error instead of throwing. */
  private applyAction(
    seatIndex: number,
    action: PlayerActionType,
    amount: number | undefined,
    source: ActionSource
  ): ActionError | null {
    const hand = this.hand!;
    const seat = this.state.seats[seatIndex]!;
    const contrib = hand.contrib.get(seat.playerId)!;
    const highBet = this.state.currentHighBet;
    const toCall = Math.max(0, highBet - seat.currentBet);
    const maxTotal = seat.currentBet + seat.stack;
    const potBefore = this.committedTotal();

    let pay = 0;
    let recorded: PlayerActionType = action;
    let label = '';

    switch (action) {
      case 'fold':
        label = 'Fold';
        break;
      case 'check':
        if (toCall > 0) return { code: 'CANNOT_CHECK', message: `Check nicht möglich — ${toCall} zu callen.` };
        label = 'Check';
        break;
      case 'call':
        if (toCall <= 0) return { code: 'NOTHING_TO_CALL', message: 'Nichts zu callen — checke stattdessen.' };
        pay = Math.min(toCall, seat.stack);
        recorded = pay === seat.stack ? 'allin' : 'call';
        label = recorded === 'allin' ? `All-In ${pay}` : `Call ${pay}`;
        break;
      case 'bet':
      case 'raise':
      case 'allin': {
        if (action === 'bet' && highBet > 0) return { code: 'INVALID_ACTION', message: 'Es gibt schon einen Einsatz — nutze Raise.' };
        if (action === 'raise' && highBet === 0) return { code: 'INVALID_ACTION', message: 'Noch kein Einsatz — nutze Bet.' };
        if (seat.stack <= 0) return { code: 'INVALID_ACTION', message: 'Keine Chips mehr.' };
        let target: number;
        if (action === 'allin') {
          target = maxTotal;
        } else {
          if (amount === undefined || !Number.isSafeInteger(amount) || amount <= 0) {
            return { code: 'INVALID_AMOUNT', message: 'Ungültiger Betrag.' };
          }
          target = Math.min(amount, maxTotal); // "raise to" semantics, capped at all-in
        }
        const isAllIn = target === maxTotal;
        if (target <= highBet) {
          if (!isAllIn) {
            return { code: 'RAISE_TOO_SMALL', message: `Mindestens auf ${this.state.minRaiseTo} erhöhen.` };
          }
          // All-in for no more than the call amount = calling all-in.
          pay = seat.stack;
          recorded = 'allin';
          label = `All-In ${pay}`;
          break;
        }
        if (hand.raiseLocked.has(seatIndex)) {
          return {
            code: 'RAISE_NOT_ALLOWED',
            message: 'Ein zu kleines All-In öffnet die Setzrunde nicht erneut — nur Call oder Fold.',
          };
        }
        const legality = evaluateRaiseLegality({
          currentHighBet: highBet,
          lastFullRaiseSize: hand.lastFullRaiseSize,
          bigBlind: hand.bigBlind,
          newTotalBet: target,
          isAllIn,
        });
        if (!legality.isValid) {
          return { code: 'RAISE_TOO_SMALL', message: `Mindestens auf ${this.state.minRaiseTo} erhöhen.` };
        }
        pay = target - seat.currentBet;
        recorded = isAllIn ? 'allin' : action;
        const others = this.ableSeatIndices().filter((i) => i !== seatIndex);
        if (legality.reopensAction) {
          hand.toAct = new Set(others);
          hand.raiseLocked.clear();
          hand.lastFullRaiseSize = legality.nextLastFullRaiseSize;
        } else {
          // Short all-in: everyone must respond, but players who already acted may not re-raise.
          for (const o of others) {
            if (!hand.toAct.has(o)) {
              hand.raiseLocked.add(o);
              hand.toAct.add(o);
            }
          }
        }
        this.state.currentHighBet = target;
        this.state.minRaiseTo = legality.nextMinRaiseTo;
        label = isAllIn ? `All-In ${target}` : `${action === 'bet' ? 'Bet' : 'Raise'} ${target}`;
        break;
      }
    }

    this.commitChips(seat, pay);
    if (action === 'fold') {
      seat.status = 'folded';
      contrib.folded = true;
    } else if (seat.stack === 0) {
      seat.status = 'allin';
    }
    hand.toAct.delete(seatIndex);
    hand.raiseLocked.delete(seatIndex);
    seat.lastActionLabel = source === 'timeout' ? `${label} (Zeit)` : label;
    this.recordAction(seat, recorded, pay, potBefore);
    this.state.potTotal = this.committedTotal();

    this.clearTurnTimer();
    this.state.turnDeadlineTs = null;
    this.continueBetting(seatIndex, false);
    return null;
  }

  private recordAction(seat: ServerSeatState, action: PlayerActionType, amount: number, potBefore: number): void {
    const hand = this.hand!;
    hand.actions.push({
      seq: hand.actions.length + 1,
      street: this.state.street as BettingStreet,
      seatIndex: seat.seatIndex,
      playerId: seat.playerId,
      action,
      amount,
      potBefore,
      isAllIn: action !== 'fold' && seat.stack === 0 && amount > 0,
      ts: this.now(),
    });
  }

  /** Fold a player who leaves / is kicked, regardless of whose turn it is. */
  private foldOutOfTurn(seatIndex: number, source: ActionSource): void {
    const hand = this.hand;
    if (!hand || hand.phase === 'complete') return;
    const seat = this.state.seats[seatIndex];
    if (!seat) return;
    const contrib = hand.contrib.get(seat.playerId);
    if (!contrib || contrib.folded) return;

    if (hand.phase === 'betting' && this.state.activeSeatIndex === seatIndex) {
      this.applyAction(seatIndex, 'fold', undefined, source);
      return;
    }
    const potBefore = this.committedTotal();
    seat.status = 'folded';
    seat.lastActionLabel = 'Fold';
    contrib.folded = true;
    hand.toAct.delete(seatIndex);
    hand.raiseLocked.delete(seatIndex);
    this.recordAction(seat, 'fold', 0, potBefore);

    if (this.liveContribs().length <= 1) {
      this.endHandByFold();
    } else if (hand.phase === 'betting' && this.isRoundComplete()) {
      this.endBettingRound();
    }
  }

  private endBettingRound(): void {
    const hand = this.hand!;
    this.clearTurnTimer();
    for (const seat of this.state.seats) {
      if (!seat || !hand.contrib.has(seat.playerId)) continue;
      seat.currentBet = 0;
      if (seat.status === 'active') seat.lastActionLabel = undefined;
    }
    this.state.sidePots = this.computePots();
    this.state.currentHighBet = 0;
    this.state.minRaiseTo = hand.bigBlind;
    this.state.activeSeatIndex = null;
    this.state.turnDeadlineTs = null;
    hand.lastFullRaiseSize = hand.bigBlind;
    hand.raiseLocked.clear();
    hand.toAct.clear();

    if (this.state.street === 'river') {
      this.showdown();
      return;
    }
    const able = this.ableSeatIndices();
    if (able.length <= 1) {
      this.startRunout();
      return;
    }
    this.dealNextStreet();
    hand.toAct = new Set(able);
    this.continueBetting((hand.dealerSeat + 1) % this.state.config.maxSeats, true);
  }

  private dealNextStreet(): void {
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
  private startRunout(): void {
    const hand = this.hand!;
    hand.phase = 'runout';
    for (const c of this.liveContribs()) {
      const seat = this.state.seats[c.seatIndex];
      if (seat && seat.playerId === c.playerId) seat.shownCardIndices = [0, 1];
    }
    this.scheduleRunoutStep();
  }

  private scheduleRunoutStep(): void {
    const hand = this.hand!;
    if (this.state.street === 'river') {
      this.showdown();
      return;
    }
    const handId = hand.handId;
    this.clearPhaseTimer();
    this.phaseTimer = setTimeout(() => {
      void this.enqueue(() => {
        this.phaseTimer = null;
        if (this.hand?.handId !== handId || this.hand.phase !== 'runout') return;
        this.dealNextStreet();
        this.scheduleRunoutStep();
        this.broadcastState();
      });
    }, this.timings.runoutStepMs);
  }

  private showdown(): void {
    const hand = this.hand!;
    hand.phase = 'complete';
    hand.reachedShowdown = true;
    this.clearTurnTimer();
    this.clearPhaseTimer();
    this.state.street = 'showdown';
    this.state.activeSeatIndex = null;
    this.state.turnDeadlineTs = null;

    const scores = new Map<string, number>();
    const handNames = new Map<string, string>();
    for (const c of this.liveContribs()) {
      const seat = this.state.seats[c.seatIndex]!;
      const evaluated = evaluateHand([...(seat.serverHoleCards ?? []), ...this.state.board]);
      scores.set(c.playerId, evaluated.score);
      handNames.set(c.playerId, evaluated.name);
      seat.lastActionLabel = evaluated.name;
    }
    const potTotal = this.committedTotal();
    const rake = this.economy.calculateRake({
      potTotal,
      bigBlind: hand.bigBlind,
      sawFlop: hand.sawFlop,
      tierId: this.state.config.tierId,
    });
    const pots = this.applyRake(this.computePots(), rake.rakeAmount);
    const seatByPlayer = new Map([...hand.contrib.values()].map((c) => [c.playerId, c.seatIndex]));
    const payouts = distributeShowdownPots(pots, scores, seatByPlayer, hand.dealerSeat, this.state.config.maxSeats);
    this.completeHand(payouts, rake, handNames, potTotal);
  }

  private endHandByFold(): void {
    const hand = this.hand!;
    hand.phase = 'complete';
    this.clearTurnTimer();
    this.clearPhaseTimer();
    this.state.activeSeatIndex = null;
    this.state.turnDeadlineTs = null;
    const winner = this.liveContribs()[0];
    const potTotal = this.committedTotal();
    const rake = this.economy.calculateRake({
      potTotal,
      bigBlind: hand.bigBlind,
      sawFlop: hand.sawFlop,
      tierId: this.state.config.tierId,
    });
    const payouts: PayoutResult[] = winner ? [{ playerId: winner.playerId, amount: rake.netPotAfterRake }] : [];
    this.completeHand(payouts, rake, new Map(), potTotal);
  }

  private completeHand(
    payouts: PayoutResult[],
    rake: RakeResult,
    handNames: Map<string, string>,
    potTotal: number
  ): void {
    const hand = this.hand!;
    const endedAt = this.now();

    const winners: HandLogEntry['winners'] = [];
    for (const p of payouts) {
      if (p.amount <= 0) continue;
      const c = hand.contrib.get(p.playerId);
      const seat = c ? this.state.seats[c.seatIndex] : null;
      if (seat && seat.playerId === p.playerId) {
        seat.stack += p.amount;
        if (!hand.reachedShowdown) seat.lastActionLabel = `Gewinnt ${p.amount}`;
      }
      winners.push({
        playerId: p.playerId,
        name: hand.names.get(p.playerId) ?? '?',
        amount: p.amount,
        handName: handNames.get(p.playerId),
      });
    }
    winners.sort((a, b) => b.amount - a.amount);

    for (const seat of this.state.seats) {
      if (!seat) continue;
      seat.currentBet = 0;
      seat.totalCommitted = 0;
    }
    Object.assign(this.state, {
      potTotal: 0,
      sidePots: [],
      currentHighBet: 0,
      minRaiseTo: 0,
      activeSeatIndex: null,
      turnDeadlineTs: null,
    });
    this.state.actionSeq += 1;

    const board = [...this.state.board];
    const summary = winners.length
      ? winners
          .map((w) => `${w.name} gewinnt ${w.amount}${w.handName ? ` mit ${w.handName}` : ''}`)
          .join(', ') + (hand.reachedShowdown ? '' : ' (ohne Showdown)')
      : 'Hand beendet';

    const actions = hand.actions.map((a) => ({ ...a }));
    this.state.lastHandLog = {
      handId: hand.handId,
      timestamp: endedAt,
      summary,
      sawFlop: hand.sawFlop,
      rakeCollected: rake.rakeAmount,
      winners,
      board,
      actions,
    };

    const record: CompletedHandRecord = {
      handId: hand.handId,
      roomCode: this.roomCode,
      mode: this.state.config.mode,
      tierId: this.state.config.tierId,
      startedAt: hand.startedAt,
      endedAt,
      smallBlind: hand.smallBlind,
      bigBlind: hand.bigBlind,
      dealerSeatIndex: hand.dealerSeat,
      playerCount: hand.contrib.size,
      sawFlop: hand.sawFlop,
      reachedShowdown: hand.reachedShowdown,
      board,
      potTotal,
      rakeCollected: rake.rakeAmount,
      actions: actions.map((a) => ({ ...a })),
      winners: winners.map(({ playerId, amount, handName }) => ({ playerId, amount, handName })),
    };
    this.economy.onHandCompleted(record).catch((err: unknown) => {
      this.logger.error('[pokerTable] onHandCompleted failed', err);
    });

    // Deferred effects that must never touch a live hand.
    for (const meta of this.players.values()) {
      meta.autoFoldPending = false;
      const seat = this.seatOf(meta);
      if (seat && meta.pendingStackGrant > 0) {
        seat.stack += meta.pendingStackGrant;
        meta.pendingStackGrant = 0;
      }
    }
    if (this.pendingBlinds) {
      this.state.config = { ...this.state.config, ...this.pendingBlinds };
      this.pendingBlinds = null;
    }

    const handId = hand.handId;
    const hold = hand.reachedShowdown ? this.timings.showdownHoldMs : this.timings.showWindowMs;
    this.clearPhaseTimer();
    this.phaseTimer = setTimeout(() => {
      void this.enqueue(() => {
        this.phaseTimer = null;
        this.finishHand(handId);
      });
    }, hold);
  }

  /** Clears the table after the show/showdown window and deals the next hand if appropriate. */
  private finishHand(handId: string): void {
    if (!this.hand || this.hand.handId !== handId) return;
    this.hand = null;
    for (const seat of this.state.seats) {
      if (!seat) continue;
      const meta = this.players.get(seat.playerId)!;
      seat.serverHoleCards = null;
      seat.shownCardIndices = undefined;
      seat.lastActionLabel = undefined;
      seat.currentBet = 0;
      seat.totalCommitted = 0;
      seat.status = this.idleStatus(seat, meta);
    }
    Object.assign(this.state, {
      street: 'waiting' as Street,
      board: [],
      deck: [],
      potTotal: 0,
      sidePots: [],
      activeSeatIndex: null,
      turnDeadlineTs: null,
      currentHighBet: 0,
      minRaiseTo: 0,
    });
    if (this.autoDeal && !this.state.isPaused) this.tryStartHand();
    this.broadcastState();
  }

  /* ------------------------------------- show / muck -------------------------------------- */

  private handleShowCards(
    connId: string,
    meta: PlayerMeta,
    msg: Extract<ClientMessage, { type: 'game:showCards' }>
  ): void {
    const hand = this.hand;
    const seat = this.seatOf(meta);
    if (!hand || hand.phase !== 'complete' || msg.handId !== hand.handId || !seat || !hand.contrib.has(meta.playerId)) {
      this.sendError(connId, 'SHOW_NOT_ALLOWED', 'Karten zeigen ist gerade nicht möglich.');
      return;
    }
    if (!seat.serverHoleCards || seat.serverHoleCards.length !== 2) return;
    if (msg.mode === 'none') return; // muck: nothing revealed
    const add = msg.mode === 'both' ? [0, 1] : [msg.cardIndex ?? 0];
    const merged = new Set([...(seat.shownCardIndices ?? []), ...add]);
    seat.shownCardIndices = [...merged].sort((a, b) => a - b);
  }

  /* ---------------------------------------- helpers --------------------------------------- */

  private seatOf(meta: PlayerMeta): ServerSeatState | null {
    if (meta.seatIndex === null) return null;
    const seat = this.state.seats[meta.seatIndex];
    return seat && seat.playerId === meta.playerId ? seat : null;
  }

  /** Dealt into the current hand (any phase, folded or not). */
  private isParticipant(seat: ServerSeatState): boolean {
    return Boolean(this.hand && this.hand.contrib.has(seat.playerId));
  }

  private isLive(seat: ServerSeatState): boolean {
    const c = this.hand?.contrib.get(seat.playerId);
    return Boolean(c && !c.folded);
  }

  private idleStatus(seat: ServerSeatState, meta: PlayerMeta): ServerSeatState['status'] {
    if (!seat.isConnected) return 'away';
    if (meta.sitOutRequested || seat.stack + meta.pendingStackGrant <= 0) return 'sitting_out';
    return 'active';
  }

  private liveContribs(): PotContribution[] {
    return this.hand ? [...this.hand.contrib.values()].filter((c) => !c.folded) : [];
  }

  /** Live players who can still put chips in (not all-in). */
  private ableSeatIndices(): number[] {
    const out: number[] = [];
    for (const c of this.liveContribs()) {
      const seat = this.state.seats[c.seatIndex];
      if (seat && seat.playerId === c.playerId && seat.status === 'active' && seat.stack > 0) out.push(c.seatIndex);
    }
    return out.sort((a, b) => a - b);
  }

  private committedTotal(): number {
    let sum = 0;
    if (this.hand) for (const c of this.hand.contrib.values()) sum += c.committed;
    return sum;
  }

  /** Engine side pots + safety: a slice nobody live can win (everyone in it folded) rolls down. */
  private computePots(): SidePot[] {
    const pots = buildSidePots([...this.hand!.contrib.values()]).map((p) => ({
      amount: p.amount,
      eligiblePlayerIds: [...p.eligiblePlayerIds],
    }));
    const out: SidePot[] = [];
    for (const pot of pots) {
      if (pot.eligiblePlayerIds.length === 0 && out.length > 0) out[out.length - 1].amount += pot.amount;
      else out.push(pot);
    }
    if (out.length > 1 && out[0].eligiblePlayerIds.length === 0) {
      out[1].amount += out[0].amount;
      out.shift();
    }
    return out;
  }

  private applyRake(pots: SidePot[], rakeAmount: number): SidePot[] {
    let rest = rakeAmount;
    for (const pot of pots) {
      if (rest <= 0) break;
      const take = Math.min(rest, pot.amount);
      pot.amount -= take;
      rest -= take;
    }
    return pots;
  }

  private clockwiseFrom(start: number): number[] {
    const n = this.state.config.maxSeats;
    return Array.from({ length: n }, (_, k) => (start + k) % n);
  }

  /** Ledger, connection flags and pending rebuy names are derived right before each broadcast. */
  private refreshDerivedState(): void {
    const handLive = Boolean(this.hand && this.hand.phase !== 'complete');
    const ledger: LedgerEntry[] = [];
    for (const meta of this.players.values()) {
      if (meta.totalBuyIn === 0) continue;
      const seat = this.seatOf(meta);
      let currentStack: number;
      if (seat) {
        currentStack = seat.stack + meta.pendingStackGrant + (handLive ? seat.totalCommitted : 0);
        seat.isConnected = meta.connIds.size > 0;
      } else {
        currentStack = meta.cashedOut ?? 0;
      }
      ledger.push({
        playerId: meta.playerId,
        name: meta.name,
        totalBuyIn: meta.totalBuyIn,
        rebuyCount: meta.rebuyCount,
        currentStack,
        netProfit: currentStack - meta.totalBuyIn,
      });
    }
    this.state.ledger = ledger;
  }

  private clearTurnTimer(): void {
    if (this.turnTimer) clearTimeout(this.turnTimer);
    this.turnTimer = null;
  }

  private clearPhaseTimer(): void {
    if (this.phaseTimer) clearTimeout(this.phaseTimer);
    this.phaseTimer = null;
  }

  private clearAutoStartTimer(): void {
    if (this.autoStartTimer) clearTimeout(this.autoStartTimer);
    this.autoStartTimer = null;
  }
}
