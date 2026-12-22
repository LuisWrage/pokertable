import { practiceMove, skillFor, type Skill } from './botSkill';
import { arrivalDelayMs, drawCrowd, drawStayHands, followsClosely, guestLeaves, pairDelayMs, type Crowd } from './publicCrowd';
import { isPublicCasual } from '../src/utils/publicCasual';
import type { CasualReport } from './matchmaking/casualPool';
import { CONTEXT_VERSION, type LedgerContext } from './persistence/context';
import { pruneForCapacity } from './persistence/transport';
import { migrateRoom, outboxFull, settleHand, pruneDelivered, type RoomStorageLike, type SettleInput } from './persistence/outbox';
import emojiConfig from '../src/config/emojis.json';
import {
  buildSidePots,
  computeBlindAndFirstActorSeats,
  createShuffledDeck,
  distributeShowdownPots,
  drawRabbitHuntCards,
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
import {
  decideBotAction,
  legalizeBotAction,
  type BotDecision,
  type BotDecisionContext,
  type BotPosition,
  type BotStyle,
  type BotStreet,
} from '../src/engine/botBrain';
import { isGoodHandForTomato, TOMATO_WINDOW_MS, type TomatoTriggerInput } from '../src/utils/tomatoTrigger';
import type {
  CardCode,
  ClientMessage,
  CompetitiveJoinInfo,
  CompetitiveSessionSettlement,
  HandLogEntry,
  LastHandRevealedHand,
  LedgerEntry,
  PlayerActionType,
  PublicTableState,
  RoomConfig,
  ServerMessage,
  Street,
} from '../src/types/protocol';
import type { CompletedHandRecord, EconomyAdapter, HandActionRecord, RakeResult } from '../src/types/economy';
import { parseClientMessage } from './clientMessages';
import { foldWinShowKind, lostAsFavorite, planReaction, potReaction, ReactionBudget, reactionDelay, shownBluff } from './botReactions';
import { isRegularName } from './botNames';
import { lookForBot } from './botLook';
import type { RoomReport } from './matchmaking/matchmaker';
import { balancing } from './config/balancing.config';
import { canUseSticker, sanitizeLoadout, type CosmeticLoadout } from '../src/cosmetics/loadout';
import { between, choose, createProfile, profileName, shouldLeave, thinkMs, varyMove, type Profile, type Reaction } from './botProfile';
import {
  calculateSessionRpDelta,
  evaluateEarlyLeavePenalty,
  hasKickMajority,
  kickVotesNeeded,
  nextTimeoutHands,
  AFK_TIMEOUT_HANDS,
} from '../src/competitive/competitiveEngine';
import { getTier, type CompetitiveTier } from '../src/competitive/tiers';
import {
  buildCompetitiveRoomConfig,
  buildRoomConfig,
  parseCompetitiveRoomCode,
  bracketOfCode,
  hashPassword,
  normalizeInviteKey,
  normalizePassword,
  parseSetupFromQuery,
  randomHex,
  safeEqual,
  type RoomSetupInput,
  type SetupStore,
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
  /** How long an earned tomato stays throwable. */
  tomatoWindowMs: number;
  /** Rabbit hunt: the post-hand window restarts once with at least this long (from the click), so all can look. */
  rabbitHuntHoldMs: number;
  /** Fixed bot think time (tests). null = human-like 600–1650 ms from computeBotThinkDelayMs. */
  botThinkMs: number | null;
  /** Override seat arrivals for deterministic tests. null uses the table pacing rules. */
  botArrivalMs: number | null;
  /** Competitive: an AFK seat is checked / folded this fast instead of waiting for the shot clock. */
  afkFastFoldMs: number;
  /** Competitive: "Noch da?" grace period once a kick vote has a majority. */
  afkGraceMs: number;
  /** Competitive: a disconnected seat stays reserved this long before the session is settled. */
  reconnectGraceMs: number;
  /** Competitive test phase: simulated opponents join a human's kick vote after a random delay in this range. */
  simVoteMinMs: number;
  simVoteMaxMs: number;
}

export const DEFAULT_TIMINGS: TableTimings = {
  showWindowMs: 4000,
  showdownHoldMs: 5000,
  runoutStepMs: 1200,
  autoStartDelayMs: 2500,
  emojiCooldownMs: 1500,
  tomatoWindowMs: TOMATO_WINDOW_MS,
  rabbitHuntHoldMs: 5000,
  botThinkMs: null,
  botArrivalMs: null,
  afkFastFoldMs: 250,
  afkGraceMs: 8000,
  reconnectGraceMs: 90_000,
  simVoteMinMs: 1200,
  simVoteMaxMs: 2200,
};

/**
 * Regular bot names (luis, 2026-12-18): a recurring "player" sits at one table at a time. The worker connects the
 * room to the MatchDirectory, which leases each regular to one room. Without a client every bot gets a generated name.
 */
export interface RegularNameClient {
  lease(count: number, exclude: string[]): Promise<string[]>;
  renew(names: string[]): Promise<string[]>;
  release(names: string[]): void;
}
/** Share of new unmarked bots that come from the regular cast; the rest get a fresh generated name. */
export /** Matchmaker report: re-send a confirmed, unchanged state after this long; retry backoff cap (W4). */
const MATCH_REPORT_REFRESH_MS = 60_000;
const MATCH_REPORT_RETRY_CAP_MS = 30_000;
const REGULAR_SHARE = 0.9;
const REGULAR_POOL = 2;
const REGULAR_RENEW_MS = 5 * 60_000;
const REGULAR_IDLE_MS = 30_000;


export interface TableTransport {
  /** Deliver one server message to one connection. */
  send(connId: string, msg: ServerMessage): void;
  /** Close a connection (flood abuse, room full, password brute force). Optional for tests. */
  close?(connId: string, code: number, reason: string): void;
}

/** Abuse limits. Exported so tests and the room wrapper share one source of truth. */
export const LIMITS = {
  /** Token bucket per connection: sustained rate and burst size. */
  msgRefillPerSec: 20,
  msgBurst: 40,
  /** More dropped frames than this within the window closes the connection. */
  abuseWindowMs: 10_000,
  maxDroppedPerWindow: 100,
  /** Client messages waiting in the serial task queue (all connections together). */
  maxQueuedMessages: 256,
  /** WebSocket connections per room (players + spectators). */
  maxConnections: 40,
  /** Wrong password attempts per connection before it is closed. */
  maxWrongPasswords: 5,
  /** Wrong passwords the whole room accepts in a row; one more is allowed per refill interval. */
  roomPasswordGuesses: 20,
  passwordGuessRefillMs: 3_000,
  /** Departed players kept for ledger / re-seat memory. */
  maxDepartedPlayers: 64,
} as const;

/** WebSocket close codes used by the table. */
export const CLOSE_CODES = {
  policyViolation: 1008,
  tryAgainLater: 1013,
  /** A socket still waiting at the password made room for somebody else. The client simply reconnects. */
  madeRoom: 4001,
} as const;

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
  /** Injectable randomness for bots (style, names, decisions, think time). Defaults to Math.random. */
  botRng?: () => number;
  /**
   * Public tables (Schritt 2B): the matchmaker decides seats, fills and releases (party/matchmaking). The room only
   * executes and reports back; without a listener the table keeps its local 2A seat lifecycle.
   */
  match?: MatchListener;
  storage?: RoomStorageLike;
  /** Keeps the rules of a table made by a player across a server restart. Without it a restarted table starts over. */
  setupStore?: SetupStore;
  /** 2F: a hand was settled into the outbox. The Worker sets a Durable Object alarm to deliver it. */
  onSettled?: () => void;
}

export interface MatchListener {
  /** 'ranked' tables are human-only: the room refuses every simulated opponent. */
  pool: 'practice' | 'ranked';
  /** A held chair was taken by the person it was held for. */
  confirmed(reservationId: string): void;
  /**
   * Occupancy changed (called after state broadcasts, deduplicated). A returned promise is the delivery: only a
   * resolved report counts as known to the directory; a rejected one is retried with backoff (latest state).
   */
  report(r: RoomReport): void | Promise<unknown>;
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
type ActionSource = 'player' | 'timeout' | 'auto' | 'bot';

interface ConnInfo {
  /** Seated player bound to this socket (null = spectator / not seated). */
  playerId: string | null;
  /** Player who last left from this socket — lets the same socket re-sit with its old stack. */
  lastPlayerId: string | null;
  /** Password rooms: false until the socket proved it may watch (password, seat token, creator). */
  authorized: boolean;
  wrongPasswords: number;
  /** Public table of a player: this socket brought the invite key (or created the table). */
  invited: boolean;
  /** Emoji cooldown keyed per connection (survives leave / rejoin under a new identity). */
  lastEmojiTs: number;
}

interface RateState {
  tokens: number;
  lastRefill: number;
  windowStart: number;
  dropped: number;
  closed: boolean;
}

/**
 * Compact memory of a player who left / was kicked. Keeps the ledger row and the cashed-out
 * stack so a returning player re-sits with that stack instead of a fresh buy-in.
 */
interface DepartedPlayer {
  playerId: string;
  /** '' when kicked: the old token can no longer be used. */
  seatToken: string;
  name: string;
  nameKey: string;
  totalBuyIn: number;
  rebuyCount: number;
  cashedOut: number;
  kicked: boolean;
  lastEmojiTs: number;
  departedAt: number;
  /** Bots never hand their seat memory / stack to a human with the same name. */
  isBot: boolean;
  /** Competitive: the settlement of this session, re-sent if the player's socket comes back with its token. */
  settlement?: CompetitiveSessionSettlement;
}

/** Competitive bookkeeping of one seated player (humans and simulated opponents). Server-only. */
interface CompetitiveTrack {
  buyInTotal: number;
  activeHands: number;
  consecutiveTimeoutHands: number;
  isAfk: boolean;
  kickVotes: Set<string>;
  graceDeadlineAt: number | null;
  pendingKick: boolean;
  /** Current hand: own decision taken / turn reached / shot clock ran out. */
  actedThisHand: boolean;
  hadTurnThisHand: boolean;
  hadTimeoutThisHand: boolean;
  /** Profile values from the join (test phase: the profile lives on the client). */
  strikesInLast24h: number;
  currentRp: number;
  /** Why the seat is being settled once a pending leave (all-in) completes. */
  exitReason: CompetitiveSessionSettlement['reason'] | null;
  graceTimer: ReturnType<typeof setTimeout> | null;
  disconnectTimer: ReturnType<typeof setTimeout> | null;
  voteTimers: Array<ReturnType<typeof setTimeout>>;
}

/** Seated player (the `players` map only ever contains seated players). */
interface PlayerMeta {
  skill?: Skill;
  visitId: string;
  /** When this visit began (2F ledger registration). */
  joinedMs?: number;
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
  /** Left while all-in / during a runout: stays in the hand, vacated + cashed out after it. */
  leavePending: boolean;
  /** The pending leave is a kick by the host: the seat token is already void. */
  kicked: boolean;
  /** One tomato earned by a bad beat / painful fold in `handId`. Server-only; consumed by the throw. */
  tomatoCharge: { handId: string; expiresAt: number } | null;
  /** Server-side bot: no sockets, always "connected", acts through the bot brain. */
  isBot: boolean;
  /** Bot play style (server-only, never broadcast). */
  profile?: Profile;
  /** Competitive test phase: bot that stands in for a real opponent. */
  isSimulatedOpponent: boolean;
  /** Public table of a player: came through the invite link, so nobody takes this chair away. */
  invited?: boolean;
  /** Competitive rooms only. */
  comp: CompetitiveTrack | null;
}

/** A spectator asked for a bot's seat during a hand: executed right after the hand. */
interface SeatReservation {
  connId: string;
  reservationId: string;
  msg: Extract<ClientMessage, { type: 'seat:join' }>;
}

interface HandState {
  starts: Map<string, { startChips: number; visitId: string }>;
  /** Ledger registration (2F): kind and visit start of each participant, captured when the hand starts. */
  who: Map<string, { ai: boolean; joinedMs: number }>;
  awards: SettleInput['awards'];
  pending?: SettleInput;
  settlementFailures?: number;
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
  publicBoardAtLock?: CardCode[];
  phase: 'betting' | 'runout' | 'complete';
  reachedShowdown: boolean;
  /** Unmatched top of the biggest contribution, returned when betting closed for the hand. */
  uncalledReturn?: PayoutResult;
  /** Bets / raises on the current street (blinds excluded) — bot context. */
  raisesThisStreet: number;
  /** Last preflop raiser (bot c-bet logic). */
  preflopAggressor: string | null;
}

interface ActionError {
  code: string;
  message: string;
}

const EMOJI_IDS = new Set<string>((emojiConfig as Array<{ id: string }>).map((e) => e.id));
const MAX_NAME_LENGTH = 18;

/** Ledger order for revealed hands: winners first, then everyone else, each group in seat order. */
function byWinnerThenSeat(a: LastHandRevealedHand, b: LastHandRevealedHand): number {
  return Number(b.isWinner) - Number(a.isWinner) || a.seatIndex - b.seatIndex;
}

function sanitizeName(raw: string): string {
  // Strip control chars, collapse whitespace, cap length.
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME_LENGTH);
}

function nameKeyOf(name: string): string {
  return name.normalize('NFKC').toLowerCase();
}

function newPlayerId(): string {
  return typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `p-${randomHex(16)}`;
}

/* ------------------------------------------------------------------------------------------ */
/* PokerTable — transport-agnostic, server-authoritative room core                             */
/* ------------------------------------------------------------------------------------------ */

/**
 * Server-side show-card guard (pure). Show One / Show Both is accepted only while the hand is complete, its
 * post-hand window is open, and the message names exactly that hand.
 */
export function isShowWindowOpen(input: {
  handPhase: 'betting' | 'runout' | 'complete' | null;
  handId: string | null;
  showWindowHandId: string | null;
  requestedHandId: string;
}): boolean {
  const { handPhase, handId, showWindowHandId, requestedHandId } = input;
  if (handPhase !== 'complete' || !handId) return false;
  return showWindowHandId === handId && requestedHandId === handId;
}

export class PokerTable {
  readonly roomCode: string;
  private readonly economy: EconomyAdapter;
  private readonly transport: TableTransport;
  private readonly timings: TableTimings;
  private readonly deckFactory: () => CardCode[];
  private readonly now: () => number;
  /** When this room object came up (2F: table instance opening time for the ledger). */
  private readonly openedMs: number;
  /** 2F: called after a hand was durably settled, so the host can wake the outbox transport. */
  private readonly onSettled?: () => void;
  private readonly logger: Pick<Console, 'error'>;

  private state: ServerTableState;
  private passwordHash: string | null = null;
  private passwordGuesses = { left: LIMITS.roomPasswordGuesses as number, since: 0 };
  private explicitlyConfigured = false;
  private creatorConnId: string | null = null;
  private hostPlayerId: string | null = null;
  private readonly conns = new Map<string, ConnInfo>();
  /** Seated players only. Players who leave are moved to `departed` (compact, capped). */
  private readonly players = new Map<string, PlayerMeta>();
  private readonly departed = new Map<string, DepartedPlayer>();
  /** First-buy-in order of every ledger row (keeps the ledger order stable across leave/rejoin). */
  private readonly ledgerOrder = new Map<string, number>();
  private ledgerSeq = 0;
  private readonly reservedSeats = new Set<number>();
  private readonly rates = new Map<string, RateState>();
  /** Per connection: fingerprint + viewer of the last state:sync (skip identical re-sends). */
  private readonly synced = new Map<string, { fp: string; playerId: string | null }>();
  private queuedMessages = 0;
  private hand: HandState | null = null;
  private readonly storage?: RoomStorageLike;
  readonly publicCasual: boolean;
  onCasualReport?: (report: CasualReport) => void;
  /** Public table of a player: key of the invite link. Server-only, never part of the state. */
  private inviteKey: string | null = null;
  private lastCasualReport = '';
  private lastReportAt = 0;
  private classicSeat = -1;
  private handCounter = 0;
  private autoDeal = false;
  private pendingBlinds: { smallBlind: number; bigBlind: number } | null = null;
  private readonly setupStore?: SetupStore;

  private turnTimer: ReturnType<typeof setTimeout> | null = null;
  /** Runout steps and show/showdown hold. Frozen (remaining time kept) while the table is paused. */
  private phaseTimer: ReturnType<typeof setTimeout> | null = null;
  private phaseTask: { fn: () => void | Promise<void>; dueAt: number; gen: number } | null = null;
  private phaseRemainingMs: number | null = null;
  private phaseGen = 0;
  private autoStartTimer: ReturnType<typeof setTimeout> | null = null;
  /** Pending bot move of the active seat. Cleared with the turn timer (hand end, pause, reset, dispose). */
  private botActionTimeout: ReturnType<typeof setTimeout> | null = null;
  private readonly botRng: () => number;
  /** Bot seats claimed by spectators during a running hand (seatIndex -> reservation). */
  private readonly seatReservations = new Map<number, SeatReservation>();
  private queue: Promise<void> = Promise.resolve();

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
    this.match = opts.match ?? null;
    this.codePool = bracketOfCode(this.roomCode)?.pool ?? null;
    const competitiveTier = parseCompetitiveRoomCode(this.roomCode);
    if (competitiveTier) {
      this.storage = opts.storage;
      if (this.storage) migrateRoom(this.storage, this.now());
      // Competitive tables are configured by their code alone (fixed tier rules, never by query / HTTP setup).
      this.state = this.createInitialState(buildCompetitiveRoomConfig(this.roomCode, competitiveTier));
      this.state.competitive = { tierId: competitiveTier, shotClockSec: this.state.config.turnTimerSec, rabbitHuntEnabled: false };
      this.explicitlyConfigured = true;
    } else if (this.publicCasual) {
      this.state = this.createInitialState(buildRoomConfig(this.roomCode, {
        smallBlind: 5, bigBlind: 10, startingStack: balancing.stacks.startBB * 10,
        maxSeats: balancing.publicTable.seats, turnTimerSec: 25, fillEmptySeatsWithBots: true,
      }));
      this.explicitlyConfigured = true;
      this.classicSeat = this.botRng() < 0.28 ? 1 : -1;
    } else {
      this.setupStore = opts.setupStore;
      const saved = this.setupStore?.load() ?? null;
      this.state = this.createInitialState(saved?.config ?? buildRoomConfig(this.roomCode, null));
      if (saved) {
        this.passwordHash = saved.passwordHash;
        this.inviteKey = saved.inviteKey;
        this.explicitlyConfigured = true;
      }
    }
  }

  /* ---------------------------------- public entry points --------------------------------- */

  /**
   * A WebSocket connected. `params` = URL query: create params (creator), `pid`+`token`
   * (reconnect) and/or `pw` (room password, required to watch a password-protected room).
   */
  connect(connId: string, params: Record<string, string | undefined> = {}): Promise<void> {
    this.rateOf(connId);
    return this.enqueue(async () => {
      const pid = params.pid ?? params.playerId;
      const token = params.token ?? params.seatToken;
      if (this.conns.size >= LIMITS.maxConnections && !this.closeOldestWaiting() && !(pid && token && this.seatedTokenMatches(pid, token))) {
        this.sendError(connId, 'ROOM_FULL', 'Dieser Tisch hat zu viele Verbindungen.');
        this.closeConn(connId, CLOSE_CODES.tryAgainLater, 'room full');
        return;
      }
      const conn: ConnInfo = {
        playerId: null,
        lastPlayerId: null,
        authorized: false,
        wrongPasswords: 0,
        invited: false,
        lastEmojiTs: Number.NEGATIVE_INFINITY,
      };
      this.conns.set(connId, conn);

      const setup = parseSetupFromQuery(params);
      if (setup && (await this.applySetup(setup, connId))) {
        this.creatorConnId = connId;
        this.syncBotSeats();
        // The room only now knows that it is public: lease the first regular names before the first guest arrives.
        if (this.isOpenTable()) void this.prepareRegulars();
      }
      conn.invited = this.isOpenTable() && (this.creatorConnId === connId || this.bringsInvite(params.inv));
      if (!this.passwordHash || this.creatorConnId === connId) conn.authorized = true;

      if (pid && token) {
        const meta = this.players.get(pid);
        const gone = this.departed.get(pid);
        if (meta && safeEqual(meta.seatToken, token)) {
          conn.authorized = true;
          this.bindConnection(connId, meta);
          this.send(connId, { type: 'session:auth', playerId: meta.playerId, seatToken: meta.seatToken });
        } else if (gone && !gone.kicked && safeEqual(gone.seatToken, token)) {
          conn.authorized = true; // left earlier with a valid identity: may watch and re-sit
          conn.lastPlayerId = gone.playerId;
          // Competitive: a session settled while this player was away (90 s disconnect, AFK kick) is handed over now.
          if (gone.settlement) this.send(connId, { type: 'competitive:sessionSettled', settlement: gone.settlement });
        } else if ((!meta && !gone) || meta?.kicked || gone?.kicked) {
          this.sendError(connId, 'SESSION_EXPIRED', 'Deine Sitzung ist abgelaufen — bitte setz dich neu hin.');
        } else if (meta) {
          this.sendError(connId, 'INVALID_SEAT_TOKEN', 'Ungültiger Sitz-Schlüssel.');
        }
      }

      if (!conn.authorized) {
        const pw = params.pw ?? params.password;
        if (!(await this.checkPassword(connId, pw))) return; // error sent; no state for this socket
        conn.authorized = true;
      }
      if (this.isPublic()) {
        this.releaseAbsentSeats();
        this.syncBotSeats();
      }
      if (this.autoDeal) this.scheduleAutoStart();
      this.broadcastState();
    });
  }

  /** A WebSocket closed or errored. */
  disconnect(connId: string): Promise<void> {
    this.rates.delete(connId);
    return this.enqueue(() => {
      const info = this.conns.get(connId);
      this.conns.delete(connId);
      this.synced.delete(connId);
      if (this.creatorConnId === connId) this.creatorConnId = null;
      this.dropReservationsOf(connId);
      if (this.isPublic() && !this.hasAudience()) this.cancelArrivals();
      if (this.regulars && !this.hasAudience()) this.scheduleRegularIdleCheck();
      if (info?.playerId) {
        const meta = this.players.get(info.playerId);
        if (meta) {
          meta.connIds.delete(connId);
          if (meta.connIds.size === 0) this.onPlayerWentAway(meta);
        }
      }
      if (this.isPublic()) { this.releaseAbsentSeats(); this.scheduleArrival(); }
      this.ensureHost();
      this.broadcastState();
    });
  }

  /** Raw inbound frame from a WebSocket. Flood control happens here, before anything is queued. */
  handleRaw(connId: string, raw: unknown): Promise<void> {
    if (!this.takeToken(connId)) return Promise.resolve();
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
      ok = await this.applySetup(setup, null);
      if (ok) {
        this.syncBotSeats();
        this.broadcastState();
      }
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

  /** TEST/DEBUG ONLY — sizes of the internal bookkeeping maps. */
  debugStats(): { connections: number; players: number; departed: number; queuedMessages: number } {
    return {
      connections: this.conns.size,
      players: this.players.size,
      departed: this.departed.size,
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
    return this.botActionTimeout !== null;
  }

  dispose(): void {
    this.disposed = true;
    if (this.matchReportRetry) clearTimeout(this.matchReportRetry);
    this.matchReportRetry = null;
    if (this.regularTimer) clearInterval(this.regularTimer);
    this.regularTimer = null;
    if (this.regularIdleTimer) clearTimeout(this.regularIdleTimer);
    this.regularIdleTimer = null;
    this.cancelArrivals();
    this.cancelReactions();
    this.clearTurnTimer();
    this.clearPhaseTimer();
    this.clearAutoStartTimer();
    for (const meta of this.players.values()) this.clearCompTimers(meta);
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
    if (meta?.comp) this.markAfk(meta);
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

  private closeConn(connId: string, code: number, reason: string): void {
    try {
      this.transport.close?.(connId, code, reason);
    } catch (err) {
      this.logger.error('[pokerTable] close failed', err);
    }
  }

  private rateOf(connId: string): RateState {
    let r = this.rates.get(connId);
    if (!r) {
      const t = this.now();
      r = { tokens: LIMITS.msgBurst, lastRefill: t, windowStart: t, dropped: 0, closed: false };
      this.rates.set(connId, r);
    }
    return r;
  }

  /** Token bucket (20/s, burst 40). Excess frames are dropped; sustained abuse closes the socket. */
  private takeToken(connId: string): boolean {
    const r = this.rateOf(connId);
    if (r.closed) return false;
    const t = this.now();
    if (t > r.lastRefill) {
      r.tokens = Math.min(LIMITS.msgBurst, r.tokens + ((t - r.lastRefill) / 1000) * LIMITS.msgRefillPerSec);
      r.lastRefill = t;
    }
    if (r.tokens >= 1) {
      r.tokens -= 1;
      return true;
    }
    if (t - r.windowStart > LIMITS.abuseWindowMs) {
      r.windowStart = t;
      r.dropped = 0;
    }
    r.dropped += 1;
    if (r.dropped === 1) {
      this.sendError(connId, 'RATE_LIMITED', 'Zu viele Nachrichten — bitte langsamer.');
    }
    if (r.dropped > LIMITS.maxDroppedPerWindow) {
      r.closed = true;
      this.closeConn(connId, CLOSE_CODES.policyViolation, 'flood');
    }
    return false;
  }

  /**
   * Sends state:sync to every authorized connection whose view actually changed since the
   * last sync (server-state fingerprint + viewer identity). Rejected / no-op messages cost one
   * fingerprint and send nothing.
   */
  private broadcastState(): void {
    this.refreshDerivedState();
    this.reportToMatchmaker();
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

  private broadcast(msg: ServerMessage): void {
    for (const [connId, info] of this.conns) if (info.authorized) this.send(connId, msg);
  }

  /** Password check for an unauthorized socket. Sends PASSWORD_REQUIRED / WRONG_PASSWORD on failure. */
  private async checkPassword(connId: string, candidate: string | undefined): Promise<boolean> {
    if (!this.passwordHash) return true;
    const pw = normalizePassword(candidate);
    if (!pw) {
      this.sendError(connId, 'PASSWORD_REQUIRED', 'Dieser Tisch ist passwortgeschützt.');
      return false;
    }
    if (this.refillPasswordGuesses() < 1) {
      this.sendError(connId, 'PASSWORD_LOCKED', 'Zu viele falsche Passwörter. Bitte warte kurz.');
      return false;
    }
    if (safeEqual(await hashPassword(this.roomCode, pw), this.passwordHash)) return true;
    this.passwordGuesses.left -= 1;
    this.sendError(connId, 'WRONG_PASSWORD', 'Falsches Passwort.');
    const conn = this.conns.get(connId);
    if (conn) {
      conn.wrongPasswords += 1;
      if (conn.wrongPasswords >= LIMITS.maxWrongPasswords) {
        this.closeConn(connId, CLOSE_CODES.policyViolation, 'too many wrong passwords');
      }
    }
    return false;
  }

  /** Wrong passwords left for the whole room right now (refills over time). */
  private refillPasswordGuesses(): number {
    const t = this.now();
    const refilled = Math.floor((t - this.passwordGuesses.since) / LIMITS.passwordGuessRefillMs);
    if (refilled > 0) {
      this.passwordGuesses = {
        left: Math.min(LIMITS.roomPasswordGuesses, this.passwordGuesses.left + refilled),
        since: this.passwordGuesses.since + refilled * LIMITS.passwordGuessRefillMs,
      };
    }
    return this.passwordGuesses.left;
  }

  /** In a full room the oldest socket still waiting at the password makes room. False if there is none. */
  private closeOldestWaiting(): boolean {
    for (const [connId, info] of this.conns) {
      if (info.authorized) continue;
      this.conns.delete(connId);
      this.rates.delete(connId);
      this.closeConn(connId, CLOSE_CODES.madeRoom, 'made room');
      return true;
    }
    return false;
  }

  private seatedTokenMatches(playerId: string, token: string): boolean {
    const meta = this.players.get(playerId);
    return Boolean(meta && safeEqual(meta.seatToken, token));
  }

  private tokenMatches(playerId: string, token: string): boolean {
    if (this.seatedTokenMatches(playerId, token)) return true;
    const gone = this.departed.get(playerId);
    return Boolean(gone && !gone.kicked && safeEqual(gone.seatToken, token));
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
      rabbitHuntCards: [],
      uncalledReturn: null,
      canDealerRevealRemainingBoard: false,
      nextHandAt: null,
      showWindowHandId: null,
      deck: [],
    };
  }

  private async applySetup(setup: RoomSetupInput, creatorConnId: string | null): Promise<boolean> {
    if (this.explicitlyConfigured) return false;
    if (this.state.seats.some(Boolean) || this.reservedSeats.size > 0 || this.hand) return false;
    const config = buildRoomConfig(this.roomCode, setup);
    const open = config.visibility === 'public';
    const pw = open ? null : normalizePassword(setup.password); // a public table is open to everyone
    this.inviteKey = open ? setup.inviteKey ?? null : null;
    this.passwordHash = pw ? await hashPassword(this.roomCode, pw) : null;
    this.state.seats = Array.from({ length: config.maxSeats }, () => null);
    this.explicitlyConfigured = true;
    this.changeConfig(config);
    if (this.passwordHash) {
      // Sockets that connected before the room got its password must prove it now.
      for (const [connId, info] of this.conns) {
        if (connId === creatorConnId || !info.authorized) continue;
        info.authorized = false;
        this.synced.delete(connId);
        this.sendError(connId, 'PASSWORD_REQUIRED', 'Dieser Tisch ist passwortgeschützt.');
      }
    }
    return true;
  }

  private changeConfig(patch: Partial<RoomConfig>): void {
    this.state.config = { ...this.state.config, ...patch };
    // A room nobody set up stays without a trace: looking at a random code must not fill the storage.
    if (this.explicitlyConfigured) {
      this.setupStore?.save({ config: this.state.config, passwordHash: this.passwordHash, inviteKey: this.inviteKey });
    }
  }

  private applyPendingBlinds(): void {
    if (!this.pendingBlinds) return;
    this.changeConfig(this.pendingBlinds);
    this.pendingBlinds = null;
  }

  /* ------------------------------------- dispatching -------------------------------------- */

  private async dispatch(connId: string, msg: ClientMessage): Promise<void> {
    const conn = this.conns.get(connId);
    if (!conn) return; // connection already gone
    if (msg.type === 'seat:join') {
      await this.handleJoin(connId, conn, msg);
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
    if ((msg.type.startsWith('admin:') || msg.type.startsWith('host:')) && seated.playerId !== this.hostPlayerId) {
      this.sendError(connId, 'NOT_HOST', 'Nur der Host darf das.');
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
        if (this.isPublic()) {
          const seat = this.seatOf(seated);
          if (!seat || seat.stack > 0 || seated.pendingStackGrant || this.isParticipant(seat)) {
            this.sendError(connId, 'INVALID_AMOUNT', 'Erst nach der Hand mit leerem Stack nachkaufen.');
            return;
          }
          this.handleRequestRebuy(connId, seated, this.state.config.startingStack);
          await this.handleApproveRebuy(connId, seated.playerId, true);
          if (seat.stack > 0) this.handleSitOut(connId, seated, false);
        } else this.handleRequestRebuy(connId, seated, msg.amount);
        break;
      case 'emoji:send':
        this.handleEmoji(connId, conn, seated, msg.emojiId);
        return; // emoji does not change table state
      case 'table:throwTomato':
        this.handleThrowTomato(connId, seated, msg.targetSeatIndex);
        return; // the throw does not change table state
      case 'cosmetics:equip': {
        const seat = this.seatOf(seated);
        if (seat) applyLoadout(seat, msg.loadout);
        break;
      }
      case 'table:revealRemainingBoard':
        this.handleRevealRemainingBoard(connId, seated);
        break;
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
      case 'host:setFillBots':
        this.handleSetFillBots(msg.enabled);
        break;
      case 'table:voteKickAfk':
        this.handleVoteKick(connId, seated, msg.targetSeatIndex);
        break;
      case 'table:confirmPresence':
        this.handleConfirmPresence(seated);
        break;
    }
    this.broadcastState(); // no-op when nothing visible changed
  }

  /* ------------------------------------ seats & sessions ---------------------------------- */

  private async handleJoin(
    connId: string,
    conn: ConnInfo,
    msg: Extract<ClientMessage, { type: 'seat:join' }>,
    /** Reservation id that becomes the playerId of a first-time player (bot-seat takeover after a hand). */
    preferredPlayerId?: string
  ) {
    // 0) Password rooms: a valid seat token or the correct password authorizes this socket.
    if (!conn.authorized) {
      const tokenOk = Boolean(msg.playerId && msg.seatToken && this.tokenMatches(msg.playerId, msg.seatToken));
      if (!tokenOk && !(await this.checkPassword(connId, msg.password))) return;
      if (!this.conns.has(connId)) return;
      conn.authorized = true;
      this.broadcastState(); // first state:sync for this socket, even if the join fails below
    }

    // 1) Reconnect of a SEATED player via playerId + seatToken: just rebind the socket.
    if (msg.playerId && msg.seatToken) {
      const known = this.players.get(msg.playerId);
      if (known && safeEqual(known.seatToken, msg.seatToken)) {
        const bound = conn.playerId ? this.players.get(conn.playerId) : null;
        if (bound && bound !== known) {
          this.sendError(connId, 'ALREADY_SEATED', 'Diese Verbindung sitzt bereits am Tisch.');
          return;
        }
        this.bindConnection(connId, known);
        const knownSeat = this.seatOf(known);
        if (knownSeat && msg.loadout) applyLoadout(knownSeat, msg.loadout);
        this.send(connId, { type: 'session:auth', playerId: known.playerId, seatToken: known.seatToken });
        this.broadcastState();
        return;
      }
    }
    if (conn.playerId && this.players.has(conn.playerId)) {
      this.sendError(connId, 'ALREADY_SEATED', 'Du sitzt bereits am Tisch.');
      return;
    }

    const competitive = this.isCompetitive();
    let compJoin: CompetitiveJoinInfo | null = null;
    if (competitive) {
      const tier = this.competitiveTier()!;
      if (!msg.competitive) {
        this.sendError(connId, 'COMPETITIVE_JOIN_REQUIRED', 'Competitive-Tische startest du aus der Competitive-Lobby.');
        return;
      }
      if (msg.competitive.buyIn < tier.minBuyIn || msg.competitive.buyIn > tier.maxBuyIn) {
        this.sendError(connId, 'BUYIN_OUT_OF_RANGE', `Buy-In zwischen ${tier.minBuyIn.toLocaleString('de-DE')} und ${tier.maxBuyIn.toLocaleString('de-DE')} Chips.`);
        return;
      }
      compJoin = msg.competitive;
    }
    // Competitive: the player never picks a chair; the server seats them on a free or simulated seat.
    // Public tables: the chair the matchmaker held for this person (validated below).
    const held = msg.matchReservationId
      ? [...this.matchHolds].find(([i, h]) => h.reservationId === msg.matchReservationId && this.matchHeld(i))?.[0]
      : undefined;
    if (msg.matchReservationId && held === undefined) {
      this.sendError(connId, 'RESERVATION_EXPIRED', 'Deine Platzreservierung ist abgelaufen. Bitte such erneut.');
      return;
    }
    const invited = this.isOpenTable() && conn.invited;
    const seatIndex = this.isPublic()
      ? (preferredPlayerId !== undefined && !this.isOpenTable() ? msg.seatIndex : this.publicSeatFor(connId, invited, msg.seatIndex, preferredPlayerId !== undefined))
      : held !== undefined ? held : competitive ? this.pickCompetitiveSeat(msg.seatIndex) : msg.seatIndex;
    if (this.isPublic() && seatIndex < 0) {
      this.sendError(connId, 'TABLE_FULL', 'Dieser Tisch ist voll. Wähle den nächsten Tisch.');
      return;
    }
    if (competitive && seatIndex < 0) {
      this.sendError(connId, 'TABLE_FULL', 'Dieser Competitive-Tisch ist voll.');
      return;
    }
    if (seatIndex < 0 || seatIndex >= this.state.config.maxSeats) {
      this.sendError(connId, 'INVALID_SEAT', 'Diesen Platz gibt es nicht.');
      return;
    }
    const name = sanitizeName(msg.name);
    if (!name) {
      this.sendError(connId, 'INVALID_NAME', 'Bitte gib einen Namen ein.');
      return;
    }
    const occupant = this.state.seats[seatIndex];
    const occupantMeta = occupant ? this.players.get(occupant.playerId) ?? null : null;
    // Full public table: an invited guest may also take the chair of somebody who came in through the public list.
    const yielding = occupantMeta && (occupantMeta.isBot || (invited && this.mustYield(occupantMeta))) ? occupantMeta : null;
    if ((occupant && !yielding) || this.reservedSeats.has(seatIndex)) {
      this.sendError(connId, 'SEAT_TAKEN', 'Dieser Platz ist schon besetzt.');
      return;
    }
    if (held === undefined && this.matchHeld(seatIndex)) {
      this.sendError(connId, 'SEAT_TAKEN', 'Dieser Platz ist schon für jemanden reserviert.');
      return;
    }
    const nameKey = nameKeyOf(name);
    for (const m of this.players.values()) {
      if (m.isBot) continue; // a bot with this name is renamed once the human sits down
      if (nameKeyOf(m.name) === nameKey) {
        this.sendError(connId, 'NAME_TAKEN', 'Dieser Name sitzt schon am Tisch.');
        return;
      }
    }
    const reservation = this.seatReservations.get(seatIndex);
    if (reservation && reservation.connId !== connId) {
      this.sendError(connId, 'SEAT_TAKEN', 'Dieser Platz ist schon für jemanden reserviert.');
      return;
    }
    if (occupant && yielding) {
      if (this.isParticipant(occupant)) {
        // The bot holds cards in the running hand: reserve the seat, take it over right after the hand.
        this.reserveBotSeat(connId, seatIndex, { ...msg, seatIndex, name });
        return;
      }
      this.seatReservations.delete(seatIndex);
      // Between hands (or not dealt in): make room at once.
      if (yielding.isBot) this.removeBot(yielding);
      else await this.yieldChair(yielding);
    }

    // 2) Returning player (same identity, same socket, or same name in this room session):
    //    re-sits with the stack they cashed out — never with a fresh buy-in.
    let returning: DepartedPlayer | null = null;
    let keepToken = false;
    // Competitive: every session is a fresh buy-in from the bankroll (no stack memory between sessions).
    if (!competitive && msg.playerId && msg.seatToken) {
      const gone = this.departed.get(msg.playerId);
      if (gone && !gone.kicked && safeEqual(gone.seatToken, msg.seatToken)) {
        returning = gone;
        keepToken = true;
      }
    }
    if (!competitive && !returning && conn.lastPlayerId) {
      const gone = this.departed.get(conn.lastPlayerId);
      if (gone && !gone.kicked) {
        returning = gone;
        keepToken = true;
      }
    }
    if (!competitive && !this.isPublic() && !returning) returning = this.findDepartedByName(nameKey); // token is rotated below

    const playerId = returning?.playerId ?? preferredPlayerId ?? newPlayerId();
    this.reservedSeats.add(seatIndex);
    let stack = 0;
    let addedBuyIn = 0;
    try {
      if (returning) {
        const carry = returning.cashedOut;
        if (carry > 0) {
          // The cashed-out chips go back on the table (economy: debit what onPlayerCashOut credited).
          const result = await this.economy.onPlayerBuyIn({
            playerId,
            roomCode: this.roomCode,
            requestedAmount: carry,
            tierId: this.state.config.tierId,
          });
          if (!result.approved || result.grantedStack < carry) {
            if (result.approved && result.grantedStack > 0) await this.cashOut(playerId, result.grantedStack);
            this.sendError(connId, 'BUYIN_REJECTED', result.reason ?? 'Buy-In abgelehnt.');
            return;
          }
          stack = carry;
        }
        // carry === 0: busted. Sits down with 0 and must go through game:requestRebuy + host approval.
      } else {
        const result = await this.economy.onPlayerBuyIn({
          playerId,
          roomCode: this.roomCode,
          requestedAmount: compJoin ? compJoin.buyIn : this.state.config.startingStack,
          tierId: this.state.config.tierId,
        });
        if (!result.approved || result.grantedStack <= 0) {
          this.sendError(connId, 'BUYIN_REJECTED', result.reason ?? 'Buy-In abgelehnt.');
          return;
        }
        stack = result.grantedStack;
        addedBuyIn = stack;
      }
    } finally {
      this.reservedSeats.delete(seatIndex);
    }
    if (!this.conns.has(connId)) {
      // Socket vanished during the buy-in: hand the chips straight back.
      if (stack > 0) await this.cashOut(playerId, stack);
      return;
    }

    if (returning) this.departed.delete(playerId);
    const meta: PlayerMeta = {
      playerId,
      visitId: newPlayerId(),
      joinedMs: this.now(),
      seatToken: returning && keepToken ? returning.seatToken : randomHex(24),
      name,
      seatIndex,
      connIds: new Set(),
      sitOutRequested: false,
      autoFoldPending: false,
      pendingStackGrant: 0,
      lastEmojiTs: returning?.lastEmojiTs ?? Number.NEGATIVE_INFINITY,
      totalBuyIn: (returning?.totalBuyIn ?? 0) + addedBuyIn,
      rebuyCount: returning?.rebuyCount ?? 0,
      leavePending: false,
      kicked: false,
      tomatoCharge: null,
      isBot: false,
      isSimulatedOpponent: false,
      invited,
      comp: compJoin ? this.newCompTrack(stack, compJoin.strikesInLast24h, compJoin.currentRp) : null,
    };
    this.players.set(playerId, meta);
    if (!this.ledgerOrder.has(playerId)) this.ledgerOrder.set(playerId, ++this.ledgerSeq);

    const seat: ServerSeatState = {
      seatIndex,
      playerId,
      name,
      stack,
      currentBet: 0,
      totalCommitted: 0,
      status: 'active',
      isHost: false,
      isConnected: true,
      hasCards: false,
      holeCards: null,
      serverHoleCards: null,
    };
    if (msg.loadout) applyLoadout(seat, msg.loadout);
    seat.status = this.idleStatus(seat, meta);
    this.state.seats[seatIndex] = seat;
    conn.lastPlayerId = null;
    this.bindConnection(connId, meta);
    this.send(connId, { type: 'session:auth', playerId, seatToken: meta.seatToken });
    if (stack <= 0) this.sendError(connId, 'NO_CHIPS', 'Keine Chips mehr. Frag einen Nachkauf an.');
    this.dropReservationsOf(connId);
    if (held !== undefined) {
      this.matchHolds.delete(held);
      this.match?.confirmed(msg.matchReservationId!);
    }
    this.coolingSeats.delete(seatIndex);
    this.renameBotsNamed(nameKey);
    this.ensureHost();
    this.syncBotSeats(); // seat freed during the buy-in (or a takeover) is refilled; enables auto-start with bots
    this.scheduleAutoStart();
    this.broadcastState();
    // A newcomer at a table that is already playing (often still waiting for the next deal) gets a greeting now
    // and then. The first person at a fresh table does not: the bots greet with their own arrival instead.
    if (this.handCounter > 0 && !returning) this.inviteReplies(playerId, 'welcome', undefined, 1);
  }

  private findDepartedByName(nameKey: string): DepartedPlayer | null {
    let best: DepartedPlayer | null = null;
    for (const d of this.departed.values()) {
      if (d.isBot) continue;
      if (d.nameKey === nameKey && (!best || d.departedAt >= best.departedAt)) best = d;
    }
    return best;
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
    conn.authorized = true;
    if (conn.invited) meta.invited = true;
    const wasAway = meta.connIds.size === 0;
    meta.connIds.add(connId);
    // Competitive: back within the 90 s reconnect window — the seat was kept, no penalty.
    if (meta.comp?.disconnectTimer) {
      clearTimeout(meta.comp.disconnectTimer);
      meta.comp.disconnectTimer = null;
    }
    // Reconnect / second tab: hand the still valid tomato to this socket too.
    if (meta.tomatoCharge && meta.tomatoCharge.expiresAt > this.now()) {
      const { handId, expiresAt } = meta.tomatoCharge;
      this.send(connId, { type: 'table:tomatoCharge', charge: { handId, expiresAt, remainingMs: expiresAt - this.now() } });
    }
    const seat = this.seatOf(meta);
    if (seat) {
      seat.isConnected = true;
      if (wasAway && (this.isCompetitive() || this.coolingSeats.size)) this.scheduleArrival();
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
    if (meta.comp && !meta.isBot && !meta.comp.disconnectTimer) {
      // Competitive: the seat stays reserved for 90 s; whoever does not come back is settled as a leave.
      const playerId = meta.playerId;
      meta.comp.disconnectTimer = setTimeout(() => {
        void this.enqueue(() => this.onReconnectGraceOver(playerId));
      }, this.timings.reconnectGraceMs);
    }
  }

  private async handleLeave(meta: PlayerMeta): Promise<void> {
    if (meta.leavePending) return;
    const seat = this.seatOf(meta);
    if (!seat) return;
    if (meta.comp && !meta.isBot) {
      await this.leaveCompetitive(meta, 'leave');
      return;
    }
    if (this.mustStayInHand(seat)) {
      this.leaveAfterHand(meta);
      return;
    }
    const remaining = this.vacateSeat(meta);
    this.ensureHost();
    this.syncBotSeats(); // a bot takes the free chair again
    this.broadcastState();
    await this.cashOut(meta.playerId, remaining);
  }

  /**
   * All-in (or the board is already running out): folding would only burn the player's equity. They stay in until
   * the showdown and are vacated + cashed out when the hand is finished.
   */
  private leaveAfterHand(meta: PlayerMeta): void {
    meta.leavePending = true;
    meta.sitOutRequested = true;
    meta.autoFoldPending = false;
    this.state.pendingRebuys = this.state.pendingRebuys.filter((r) => r.playerId !== meta.playerId);
  }

  /** Live in a hand whose outcome no longer needs a decision from this player. */
  private mustStayInHand(seat: ServerSeatState): boolean {
    const hand = this.hand;
    if (!hand || hand.phase === 'complete' || !this.isLive(seat)) return false;
    return seat.status === 'allin' || hand.phase === 'runout';
  }

  /**
   * Removes the player from the seat (folding a live hand first), moves them to the compact
   * `departed` memory and returns the chips to cash out.
   */
  private vacateSeat(meta: PlayerMeta): number {
    const seat = this.seatOf(meta);
    if (!seat) return 0;
    const { kicked } = meta;
    this.foldOutOfTurn(seat.seatIndex, 'auto');
    const remaining = seat.stack + meta.pendingStackGrant;
    this.clearCompTimers(meta);
    meta.pendingStackGrant = 0;
    meta.seatIndex = null;
    meta.autoFoldPending = false;
    meta.leavePending = false;
    this.state.seats[seat.seatIndex] = null;
    this.state.pendingRebuys = this.state.pendingRebuys.filter((r) => r.playerId !== meta.playerId);
    if (this.hostPlayerId === meta.playerId) this.hostPlayerId = null;

    this.releaseConnections(meta);
    const reaction = this.reactions.get(meta.playerId);
    if (reaction) clearTimeout(reaction);
    this.reactions.delete(meta.playerId);
    this.players.delete(meta.playerId);
    if (meta.isBot) this.releaseRegular(meta.name);
    // A bot that leaves exactly even (no rebuy, stack == buy-in) is a ledger ghost: it never comes back, so no row
    // and no memory. Otherwise a later bot drawing the same name would show up as a duplicate "Ren" row.
    if (meta.isBot && meta.rebuyCount === 0 && remaining === meta.totalBuyIn) {
      this.ledgerOrder.delete(meta.playerId);
      return remaining;
    }
    this.departed.set(meta.playerId, {
      playerId: meta.playerId,
      seatToken: kicked ? '' : meta.seatToken,
      name: meta.name,
      nameKey: nameKeyOf(meta.name),
      totalBuyIn: meta.totalBuyIn,
      rebuyCount: meta.rebuyCount,
      cashedOut: remaining,
      kicked,
      lastEmojiTs: meta.lastEmojiTs,
      departedAt: this.now(),
      isBot: meta.isBot,
    });
    this.pruneDeparted();
    return remaining;
  }

  /** The player's sockets go on as spectators; only a player who left on their own is recognised again. */
  private releaseConnections(meta: PlayerMeta): void {
    for (const cid of meta.connIds) {
      const c = this.conns.get(cid);
      if (!c) continue;
      c.playerId = null;
      c.lastPlayerId = meta.kicked ? null : meta.playerId;
    }
    meta.connIds.clear();
  }

  /** Caps the departed memory: drops net-zero rows without rebuys first, then the oldest. */
  private pruneDeparted(): void {
    while (this.departed.size > LIMITS.maxDepartedPlayers) {
      let victim: DepartedPlayer | null = null;
      for (const d of this.departed.values()) {
        const trivial = d.rebuyCount === 0 && d.cashedOut === d.totalBuyIn;
        if (trivial && (!victim || d.departedAt < victim.departedAt)) victim = d;
      }
      if (!victim) {
        for (const d of this.departed.values()) if (!victim || d.departedAt < victim.departedAt) victim = d;
      }
      if (!victim) return;
      this.departed.delete(victim.playerId);
      this.ledgerOrder.delete(victim.playerId);
    }
  }

  private async cashOut(playerId: string, remainingStack: number): Promise<void> {
    // Mixed rooms use opaque IDs, so accounting must rely on the server's role.
    if (this.players.get(playerId)?.isBot || this.departed.get(playerId)?.isBot || playerId.startsWith('bot-')) return;
    try {
      await this.economy.onPlayerCashOut({
        playerId,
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
        this.sendError(connId, 'NO_CHIPS', 'Keine Chips mehr. Frag einen Nachkauf an.');
      }
      this.scheduleAutoStart();
    }
  }

  private ensureHost(): void {
    const all = this.state.seats.filter((s): s is ServerSeatState => s !== null);
    for (const s of all) s.isHost = false;
    if (this.isCompetitive() || this.publicCasual) {
      this.hostPlayerId = null; // competitive tables have no host: the rules are fixed
      return;
    }
    // A bot is never the host, and at a public table neither is a stranger from the public list.
    const seated = all.filter((s) => {
      const m = this.players.get(s.playerId);
      return !m?.isBot && (!this.isOpenTable() || m?.invited);
    });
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
    if (this.state.settlementError || this.state.isPaused === paused) return;
    this.state.isPaused = paused;
    if (paused) {
      this.cancelReactions();
      this.clearTurnTimer();
      this.clearAutoStartTimer();
      this.freezePhaseTimer();
      this.state.turnDeadlineTs = null;
      if (this.hand?.phase === 'complete') this.state.nextHandAt = null;
    } else {
      if (this.hand?.phase === 'betting' && this.state.activeSeatIndex !== null) this.startTurnTimer();
      this.resumePhaseTimer();
      if (this.coolingSeats.size || this.isOpenTable()) this.scheduleArrival();
      if (this.hand?.phase === 'complete' && this.phaseTask) this.state.nextHandAt = this.phaseTask.dueAt;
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
      this.changeConfig({ smallBlind, bigBlind });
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
    // Public table: a guest who is told to sit out gets up instead of blocking the chair.
    if (this.isOpenTable() && meta.isBot) {
      if (this.isParticipant(seat)) meta.leavePending = true;
      else {
        this.retireSim(meta);
        this.syncBotSeats();
        return;
      }
    }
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
    for (const cid of meta.connIds) this.sendError(cid, 'KICKED', 'Du wurdest vom Host vom Tisch entfernt.');
    // Kicked: token invalidated, sockets stay connected as spectators only. Re-sitting under
    // the same name restores the cashed-out stack (no fresh buy-in).
    meta.kicked = true;
    meta.seatToken = '';
    const seat = this.seatOf(meta)!;
    if (this.mustStayInHand(seat)) {
      // The host decides who sits here, not who wins this pot.
      this.releaseConnections(meta);
      this.leaveAfterHand(meta);
      return;
    }
    const remaining = this.vacateSeat(meta);
    this.ensureHost();
    this.syncBotSeats();
    this.broadcastState();
    if (!meta.isBot) await this.cashOut(meta.playerId, remaining);
  }

  /* ---------------------------------------- rebuys ---------------------------------------- */

  private handleRequestRebuy(connId: string, meta: PlayerMeta, amount: number): void {
    const max = this.state.config.startingStack * 10;
    if (amount < 1 || amount > max) {
      this.sendError(connId, 'INVALID_AMOUNT', `Der Nachkauf muss zwischen 1 und ${max.toLocaleString('de-DE')} liegen.`);
      return;
    }
    const rest = this.state.pendingRebuys.filter((r) => r.playerId !== meta.playerId);
    this.state.pendingRebuys = [...rest, { playerId: meta.playerId, name: meta.name, amount }];
  }

  private async handleApproveRebuy(connId: string, playerId: string, approved: boolean): Promise<void> {
    const req = this.state.pendingRebuys.find((r) => r.playerId === playerId);
    if (!req) {
      this.sendError(connId, 'NO_PENDING_REBUY', 'Keine offene Nachkauf-Anfrage.');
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
      this.sendError(connId, 'BUYIN_REJECTED', result.reason ?? 'Nachkauf abgelehnt.');
      return;
    }
    const seat = this.seatOf(meta);
    if (!seat) {
      await this.cashOut(playerId, result.grantedStack); // left while the economy call was pending
      return;
    }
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

  private handleEmoji(connId: string, conn: ConnInfo, meta: PlayerMeta, emojiId: string): void {
    if (!canUseSticker(emojiId)) {
      this.sendError(connId, 'UNKNOWN_EMOJI', 'Unbekannter Sticker.');
      return;
    }
    const ts = this.now();
    // Keyed per player AND per connection: leaving / rejoining (even as a new identity)
    // or a second tab cannot reset the cooldown.
    if (ts - Math.max(meta.lastEmojiTs, conn.lastEmojiTs) < this.timings.emojiCooldownMs) {
      this.sendError(connId, 'RATE_LIMITED', 'Nicht so schnell mit den Stickern.');
      return;
    }
    meta.lastEmojiTs = ts;
    conn.lastEmojiTs = ts;
    this.broadcast({ type: 'emoji:broadcast', seatIndex: meta.seatIndex!, playerId: meta.playerId, emojiId, ts });
    this.inviteReplies(meta.playerId, 'emoteReply', emojiId, balancing.reactions.maxRepliesHuman);
  }

  /* ---------------------------------------- tomato ---------------------------------------- */

  private tomatoSeq = 0;

  private sendTomatoCharge(meta: PlayerMeta): void {
    const c = meta.tomatoCharge;
    const charge = c ? { handId: c.handId, expiresAt: c.expiresAt, remainingMs: Math.max(0, c.expiresAt - this.now()) } : null;
    for (const cid of meta.connIds) this.send(cid, { type: 'table:tomatoCharge', charge });
  }

  /** Grants one tomato for the current hand when the (private) hole cards qualify. Never broadcasts cards. */
  private maybeGrantTomato(seat: ServerSeatState, input: TomatoTriggerInput): void {
    const hand = this.hand;
    const meta = this.players.get(seat.playerId);
    if (!hand || !meta || meta.seatIndex !== seat.seatIndex) return;
    if (meta.tomatoCharge?.handId === hand.handId) return; // exactly one per hand
    if (!isGoodHandForTomato(input)) return;
    meta.tomatoCharge = { handId: hand.handId, expiresAt: this.now() + this.timings.tomatoWindowMs };
    this.sendTomatoCharge(meta);
  }

  /** A hand ended: tomatoes earned in an earlier hand are gone (window = until the next hand ends). */
  private expireStaleTomatoes(currentHandId: string): void {
    for (const meta of this.players.values()) {
      if (meta.tomatoCharge && meta.tomatoCharge.handId !== currentHandId) {
        meta.tomatoCharge = null;
        this.sendTomatoCharge(meta);
      }
    }
  }

  private handleThrowTomato(connId: string, meta: PlayerMeta, targetSeatIndex: number): void {
    const charge = meta.tomatoCharge;
    const ts = this.now();
    if (!charge || charge.expiresAt <= ts) {
      if (charge) {
        meta.tomatoCharge = null;
        this.sendTomatoCharge(meta);
      }
      this.sendError(connId, 'NO_TOMATO', 'Keine Tomate verfügbar.');
      return;
    }
    const fromSeatIndex = meta.seatIndex;
    if (fromSeatIndex === null) {
      this.sendError(connId, 'NOT_SEATED', 'Du sitzt nicht am Tisch.');
      return;
    }
    const target =
      targetSeatIndex >= 0 && targetSeatIndex < this.state.seats.length ? this.state.seats[targetSeatIndex] : null;
    if (!target || targetSeatIndex === fromSeatIndex) {
      this.sendError(connId, 'BAD_TOMATO_TARGET', 'Wähle einen anderen besetzten Platz.');
      return;
    }
    // Consume first: one throw per charge, no matter how many frames arrive.
    meta.tomatoCharge = null;
    this.sendTomatoCharge(meta);
    this.throwTomato(fromSeatIndex, targetSeatIndex, ts);
    // Only a human throw triggers a response, never a reply chain.
    if (target.isBot) this.react(target.playerId, 'hit', meta.playerId);
  }

  private throwTomato(fromSeatIndex: number, targetSeatIndex: number, ts: number): void {
    this.broadcast({
      type: 'table:tomatoThrown',
      id: `t${++this.tomatoSeq}-${randomHex(4)}`,
      fromSeatIndex,
      targetSeatIndex,
      thrownAt: ts,
      ...(this.state.seats[fromSeatIndex]?.throw ? { motif: this.state.seats[fromSeatIndex]!.throw } : {}),
    });
  }

  /* ----------------------------------------- bots ----------------------------------------- */

  private handleSetFillBots(enabled: boolean): void {
    if (this.state.config.fillEmptySeatsWithBots === enabled) return;
    this.changeConfig({ fillEmptySeatsWithBots: enabled });
    this.syncBotSeats();
  }

  private isBotSeat(seatIndex: number): boolean {
    const seat = this.state.seats[seatIndex];
    return Boolean(seat && this.players.get(seat.playerId)?.isBot);
  }

  private humanSeatedCount(): number {
    let n = 0;
    for (const m of this.players.values()) if (!m.isBot && m.seatIndex !== null) n += 1;
    return n;
  }

  private hasAudience(): boolean {
    return [...this.conns.values()].some(c => c.authorized && !(this.isCompetitive() && c.lastPlayerId));
  }

  /** Once a game has started, a connected spectator or busted seat may keep watching. */
  private canDeal(eligible: number[]): boolean {
    return eligible.length >= 2 && (eligible.some((i) => !this.isBotSeat(i)) || (this.autoDeal && this.hasAudience()));
  }

  /**
   * Brings the bot seats in line with `fillEmptySeatsWithBots`:
   *  on  — every free chair gets a bot (sitting out until the next deal if a hand is running), bots that were
   *        about to leave stay, and with at least one seated human the table deals on its own;
   *  off — bots that are not holding cards leave at once, bots still in the hand leave right after it.
   */
  /** A closed casual socket cannot permanently block a public chair. Dealt seats finish first. */
  private releaseAbsentSeats(): void {
    for (const meta of [...this.players.values()]) {
      if (meta.isBot || meta.invited || meta.connIds.size || meta.seatIndex === null) continue;
      const seat = this.seatOf(meta);
      if (!seat || this.isParticipant(seat)) continue;
      const remaining = this.vacateSeat(meta);
      void this.cashOut(meta.playerId, remaining);
    }
  }

  /**
   * Public casual: an empty chair first, otherwise a server seat makes room (between hands at once, else right after
   * the hand via the takeover reservation). So up to six people can sit; bots never keep a person out.
   * Table created by a player: a free chair the person picked is theirs, and an invited guest who finds only people
   * takes the chair of a random one who came in through the public list.
   */
  private publicSeatFor(connId: string, invited = false, wanted = -1, promised = false): number {
    const seats = this.state.seats;
    if (this.isOpenTable() && wanted >= 0 && wanted < seats.length && !seats[wanted] && !this.reservedSeats.has(wanted)
      && !this.seatReservations.has(wanted)) return wanted;
    const free = seats.findIndex((s, i) => !s && !this.reservedSeats.has(i) && !this.seatReservations.has(i));
    if (free >= 0) return free;
    const own = [...this.seatReservations].find(([, r]) => r.connId === connId)?.[0];
    if (own !== undefined) return own;
    const bots = seats.flatMap((s, i) => (s && this.isBotSeat(i) && !this.seatReservations.has(i) && !this.reservedSeats.has(i) ? [s] : []));
    const idle = bots.find((s) => !this.isParticipant(s));
    // After the hand: the chair that was announced, unless another one is free by now.
    const holder = promised ? this.players.get(seats[wanted]?.playerId ?? '') : undefined;
    if (holder && (holder.isBot || (invited && this.mustYield(holder)))) return wanted;
    const bot = idle ?? bots.find((s) => !this.isLive(s)) ?? bots[0];
    if (bot || !invited) return bot?.seatIndex ?? -1;
    const strangers = seats.flatMap((s, i) => {
      const m = s && this.players.get(s.playerId);
      return m && this.mustYield(m) && !this.seatReservations.has(i) && !this.reservedSeats.has(i) ? [i] : [];
    });
    return strangers.length ? choose(strangers, this.botRng) : -1;
  }

  /** Table a player created as public (CLUB code). The built-in rounds are `publicCasual`. */
  private isOpenTable(): boolean {
    return this.state.config.visibility === 'public';
  }

  private isPublic(): boolean {
    return this.publicCasual || this.isOpenTable();
  }

  private bringsInvite(candidate: string | undefined): boolean {
    const key = normalizeInviteKey(candidate);
    return Boolean(key && this.inviteKey && safeEqual(key, this.inviteKey));
  }

  /** People from the public list make room for invited guests; the host and invited guests who are here never do. */
  private mustYield(meta: PlayerMeta): boolean {
    return this.isOpenTable() && !meta.isBot && (!meta.invited || !meta.connIds.size) && meta.playerId !== this.hostPlayerId;
  }

  /** The person keeps watching with their stack remembered, like after getting up. */
  private async yieldChair(meta: PlayerMeta): Promise<void> {
    for (const cid of meta.connIds) {
      this.sendError(cid, 'SEAT_YIELDED', 'Der Tisch war voll und ein eingeladener Gast hat deinen Platz bekommen. Du schaust jetzt zu.');
    }
    const remaining = this.vacateSeat(meta);
    await this.cashOut(meta.playerId, remaining);
  }

  private syncBotSeats(): void {
    if (this.publicCasual) {
      if (!this.hasAudience()) { this.cancelArrivals(); return; }
      this.autoDeal = true;
      if (!this.hand && this.handCounter === 0 && !this.state.seats.some(Boolean)) {
        const initial = between([2, 3], this.botRng);
        for (let i = 0; i < initial; i++) this.addBot(i);
        this.tryStartHand();
        // Cold start only. Play real legal moves on the dealt deck, never synthesize cards or a pot.
        const target = between([0, 3], this.botRng);
        for (let i=0; i<24 && this.state.board.length < (target ? target + 2 : 0); i++) {
          const index = this.state.activeSeatIndex;
          if (index === null || !this.isBotSeat(index)) break;
          const seat = this.state.seats[index]!;
          const move = this.botMove(seat, this.players.get(seat.playerId)!);
          if (this.applyAction(index, move.action, move.amount, 'bot')) break;
        }
      }
      this.scheduleArrival();
      this.scheduleAutoStart();
      return;
    }
    if (this.isOpenTable()) {
      if (!this.hasAudience()) { this.cancelArrivals(); return; }
      if (this.humanSeatedCount()) this.autoDeal = true;
      this.scheduleArrival();
      this.scheduleAutoStart();
      return;
    }
    if (this.isCompetitive()) {
      this.syncSimulatedOpponents();
      return;
    }
    if (!this.state.config.fillEmptySeatsWithBots) {
      this.cancelArrivals();
      this.cancelReactions();
      for (const meta of [...this.players.values()]) {
        if (!meta.isBot) continue;
        const seat = this.seatOf(meta);
        if (seat && this.hand && this.isLive(seat)) {
          meta.leavePending = true; // plays the hand to the end, vacated in finishHand
          meta.sitOutRequested = true;
        } else {
          this.removeBot(meta);
        }
      }
      return;
    }
    for (const meta of this.players.values()) {
      if (meta.isBot && meta.leavePending && !meta.kicked) {
        meta.leavePending = false;
        meta.sitOutRequested = false;
      }
    }
    for (let i = 0; i < this.state.config.maxSeats; i++) {
      if (this.state.seats[i] || this.reservedSeats.has(i)) continue;
      if (this.coolingSeats.has(i) && this.humanSeatedCount()) this.scheduleArrival();
      else this.addBot(i);
    }
    if (!this.humanSeatedCount()) this.cancelArrivals();
    if (this.humanSeatedCount() > 0 || (this.autoDeal && this.hasAudience())) {
      this.autoDeal = true;
      this.scheduleAutoStart();
    }
  }

  private pickBotName(): string {
    const used = this.usedNameKeys();
    if (this.regulars && this.usesRegulars() && this.regularPool.length && this.botRng() < REGULAR_SHARE) {
      while (this.regularPool.length) {
        const name = this.regularPool.shift()!;
        if (!used.has(nameKeyOf(name))) {
          void this.topUpRegulars();
          return name;
        }
        this.regulars.release([name]);
      }
    }
    if (this.regulars) void this.topUpRegulars();
    return profileName(used, nameKeyOf, this.botRng);
  }

  private addBot(seatIndex: number): void {
    this.coolingSeats.delete(seatIndex);
    const cfg = this.state.config;
    const profile = createProfile(this.botRng, this.now(), this.isCompetitive());
    if (this.isOpenTable()) profile.handLimit = drawStayHands(this.botRng);
    const classic = this.publicCasual && seatIndex === this.classicSeat;
    const unmarked = this.isPublic() && !classic;
    // The marked classic bot used to be "Koi" at every table at once; it now gets a generated name like any
    // explicit bot, so no name shows up at two tables at the same time (luis, 2026-12-18).
    const name = classic ? profileName(this.usedNameKeys(), nameKeyOf, this.botRng) : this.pickBotName();
    const playerId = this.isPublic() || this.isCompetitive() ? newPlayerId() : `bot-${seatIndex}-${randomHex(4)}`;
    const tier = this.competitiveTier();
    // Competitive: a simulated opponent with a random buy-in inside the tier's range (whole big blinds).
    const stack = tier ? this.randomSimBuyIn(tier) : cfg.startingStack;
    const meta: PlayerMeta = {
      playerId,
      visitId: newPlayerId(),
      joinedMs: this.now(),
      seatToken: '',
      name,
      seatIndex,
      connIds: new Set(),
      sitOutRequested: false,
      autoFoldPending: false,
      pendingStackGrant: 0,
      lastEmojiTs: Number.NEGATIVE_INFINITY,
      totalBuyIn: stack,
      rebuyCount: 0,
      leavePending: false,
      kicked: false,
      tomatoCharge: null,
      isBot: true,
      ...(tier || unmarked ? { skill: skillFor(tier?.id, this.botRng) } : {}),
      profile,
      isSimulatedOpponent: Boolean(tier),
      comp: tier ? this.newCompTrack(stack, 0, 0) : null,
    };
    this.players.set(playerId, meta);
    this.ledgerOrder.set(playerId, ++this.ledgerSeq);
    this.state.seats[seatIndex] = {
      seatIndex,
      playerId,
      name,
      stack,
      currentBet: 0,
      totalCommitted: 0,
      // Sat down during a running hand: waits for the next deal.
      status: this.hand ? 'sitting_out' : 'active',
      isHost: false,
      isConnected: true,
      hasCards: false,
      holeCards: null,
      serverHoleCards: null,
      isBot: true,
      ...(!tier && !unmarked ? { isExplicitBot: true } : {}),
      // Some bots wear nothing, some one piece, some a whole set; a regular always comes in the same look.
      ...lookForBot({ name, playerId, regular: isRegularName(name), tier: profile.inventory, explicit: !tier && !unmarked }, this.now()),
      reservedForPlayerId: null,
      ...(tier ? { isSimulatedOpponent: true } : {}),
    };
  }

  /** Bot leaves its chair now (folds first if it was still live). Its ledger row stays. */
  private removeBot(meta: PlayerMeta): void {
    if (!meta.isBot) return;
    const seatIndex = meta.seatIndex;
    this.vacateSeat(meta);
    if (seatIndex !== null) {
      const r = this.seatReservations.get(seatIndex);
      // A reservation only makes sense while a bot sits there; an empty chair can simply be taken.
      if (r && !this.state.seats[seatIndex]) this.seatReservations.delete(seatIndex);
    }
  }

  /** A human took a bot's name: the bot picks another one. */
  private renameBotsNamed(nameKey: string): void {
    for (const meta of this.players.values()) {
      if (!meta.isBot || nameKeyOf(meta.name) !== nameKey) continue;
      this.releaseRegular(meta.name);
      meta.name = this.pickBotName();
      const seat = this.seatOf(meta);
      if (seat) seat.name = meta.name;
    }
  }

  private reserveBotSeat(connId: string, seatIndex: number, msg: Extract<ClientMessage, { type: 'seat:join' }>): void {
    this.dropReservationsOf(connId);
    const reservationId = newPlayerId();
    this.seatReservations.set(seatIndex, { connId, reservationId, msg });
    const seat = this.state.seats[seatIndex];
    if (seat) seat.reservedForPlayerId = reservationId;
    const sitting = seat && this.players.get(seat.playerId);
    if (sitting && !sitting.isBot) {
      for (const cid of sitting.connIds) {
        this.sendError(cid, 'SEAT_YIELDING', 'Nach dieser Hand bekommt ein eingeladener Gast deinen Platz.');
      }
    }
    this.sendError(connId, 'SEAT_RESERVED', this.isPublic()
      ? 'Ein Platz wird frei. Du sitzt ab der nächsten Hand am Tisch.'
      : 'Platz reserviert — du übernimmst ihn direkt nach dieser Hand.');
    this.broadcastState();
  }

  private dropReservationsOf(connId: string): void {
    for (const [seatIndex, r] of [...this.seatReservations]) {
      if (r.connId !== connId) continue;
      this.seatReservations.delete(seatIndex);
      const seat = this.state.seats[seatIndex];
      if (seat) seat.reservedForPlayerId = null;
    }
  }

  /** Right after a hand: every reserving spectator takes over the bot chair (the bot leaves first). */
  private async processSeatReservations(): Promise<void> {
    for (const [seatIndex, r] of [...this.seatReservations]) {
      this.seatReservations.delete(seatIndex);
      const seat = this.state.seats[seatIndex];
      if (seat) seat.reservedForPlayerId = null;
      const conn = this.conns.get(r.connId);
      if (!conn) continue;
      await this.handleJoin(r.connId, conn, { ...r.msg, seatIndex }, r.reservationId);
    }
  }

  /** Recover an already empty, undealt private seat. In-hand busts retire before this point. */
  private rebuyBustedBots(): void {
    if (this.isCompetitive()) return;
    for (const meta of this.players.values()) {
      if (!meta.isBot) continue;
      const seat = this.seatOf(meta);
      if (!seat || seat.stack + meta.pendingStackGrant > 0) continue;
      const amount = this.state.config.startingStack;
      seat.stack = amount;
      meta.totalBuyIn += amount;
      meta.rebuyCount += 1;
      seat.status = this.idleStatus(seat, meta);
    }
  }

  /** Position class of a dealt-in seat, counted clockwise from the small blind. */
  private botPosition(seatIndex: number): BotPosition {
    const hand = this.hand!;
    const dealtIn = new Set([...hand.contrib.values()].map((c) => c.seatIndex));
    const order = this.clockwiseFrom((hand.dealerSeat + 1) % this.state.config.maxSeats).filter((i) => dealtIn.has(i));
    const n = order.length;
    if (n <= 2) return seatIndex === hand.dealerSeat ? 'late' : 'blinds';
    const i = order.indexOf(seatIndex);
    if (seatIndex === hand.dealerSeat) return 'late';
    if (seatIndex === hand.sbSeat || seatIndex === hand.bbSeat) return 'blinds';
    const fromButton = n - 1 - i;
    if (fromButton <= 1) return 'late';
    return i - 2 < Math.ceil((n - 2) / 3) ? 'early' : 'middle';
  }

  private botContext(seat: ServerSeatState, meta: PlayerMeta): BotDecisionContext {
    const hand = this.hand!;
    return {
      style: meta.profile?.style ?? 'tag',
      holeCards: [...(seat.serverHoleCards ?? [])],
      board: [...this.state.board],
      street: this.state.street as BotStreet,
      pot: this.committedTotal(),
      currentBet: seat.currentBet,
      currentHighBet: this.state.currentHighBet,
      minRaiseTo: this.state.minRaiseTo,
      stack: seat.stack,
      bigBlind: hand.bigBlind,
      canRaise: !hand.raiseLocked.has(seat.seatIndex),
      position: this.botPosition(seat.seatIndex),
      playersInHand: this.liveContribs().length,
      raisesThisStreet: hand.raisesThisStreet,
      wasPreflopAggressor: hand.preflopAggressor === seat.playerId,
    };
  }

  private botMove(seat: ServerSeatState, meta: PlayerMeta, ctx = this.botContext(seat, meta)): BotDecision {
    const move = meta.skill ? practiceMove(ctx, meta.skill, this.botRng) : decideBotAction(ctx, this.botRng);
    return varyMove(move, ctx, meta.profile!, this.botRng);
  }

  /** Decide now, act later. Keep one pending move at most. */
  private scheduleBotTurn(): void {
    this.clearBotTimer();
    const hand = this.hand;
    const seatIndex = this.state.activeSeatIndex;
    if (!hand || hand.phase !== 'betting' || seatIndex === null || this.state.isPaused) return;
    const seat = this.state.seats[seatIndex];
    const meta = seat ? this.players.get(seat.playerId) : undefined;
    if (!seat || !meta?.isBot) return;
    if (meta.comp?.isAfk) return; // a simulated AFK opponent is fast-folded by the shot clock
    const ctx = this.botContext(seat, meta);
    const profile = meta.profile!;
    const decision = this.botMove(seat, meta, ctx);
    const remaining = (this.state.turnDeadlineTs ?? this.now()) - this.now();
    const delay = this.timings.botThinkMs ?? (seat.isExplicitBot && this.publicCasual
      ? between([700, 950], this.botRng) : thinkMs(decision, ctx, profile, remaining, this.botRng));
    const handId = hand.handId;
    const seq = this.state.actionSeq;
    this.botActionTimeout = setTimeout(() => {
      void this.enqueue(() => this.onBotTurn(handId, seq, seatIndex, decision));
    }, delay);
  }

  private onBotTurn(handId: string, seq: number, seatIndex: number, decision: BotDecision): void {
    this.botActionTimeout = null;
    const hand = this.hand;
    if (!hand || hand.handId !== handId || hand.phase !== 'betting') return;
    if (this.state.actionSeq !== seq || this.state.isPaused || this.state.activeSeatIndex !== seatIndex) return;
    const seat = this.state.seats[seatIndex];
    const meta = seat ? this.players.get(seat.playerId) : undefined;
    if (!seat || !meta?.isBot) return;
    // Re-clamp against the live table (a player may have left meanwhile).
    const move = legalizeBotAction(decision, this.botContext(seat, meta));
    const err = this.applyAction(seatIndex, move.action, move.amount, 'bot');
    if (err) {
      this.logger.error('[pokerTable] bot move rejected', err);
      const canCheck = seat.currentBet >= this.state.currentHighBet;
      this.applyAction(seatIndex, canCheck ? 'check' : 'fold', undefined, 'bot');
    }
    this.broadcastState();
  }

  private readonly reactionBudget = new ReactionBudget();
  private readonly reactions = new Map<string, ReturnType<typeof setTimeout>>();

  private cancelReactions(): void {
    for (const timer of this.reactions.values()) clearTimeout(timer);
    this.reactions.clear();
    for (const timer of this.botThrows.values()) clearTimeout(timer);
    this.botThrows.clear();
    for (const timer of this.botShows.values()) clearTimeout(timer);
    this.botShows.clear();
  }

  private readonly botThrows = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly botShows = new Map<string, ReturnType<typeof setTimeout>>();

  /**
   * A bot that earned a tomato in this hand always throws it (luis, 2026-12-18), at the biggest winner, a moment
   * after the hand ends. Same rule as for people: one per hand, only inside the window, only while someone watches.
   */
  private scheduleBotThrow(meta: PlayerMeta, hand: HandState, log: HandLogEntry): boolean {
    const charge = meta.tomatoCharge;
    if (!meta.isBot || !charge || charge.handId !== hand.handId || this.botThrows.has(meta.playerId)) return false;
    const target = [...log.winners].filter(w => w.playerId !== meta.playerId).sort((a, b) => b.amount - a.amount)[0];
    if (!target) return false;
    const id = meta.playerId;
    const timer = setTimeout(() => {
      void this.enqueue(() => {
        if (this.botThrows.get(id) !== timer) return;
        this.botThrows.delete(id);
        const now = this.now();
        const c = meta.tomatoCharge;
        const to = this.players.get(target.playerId);
        if (this.hand !== hand || this.state.isPaused || this.players.get(id) !== meta || meta.seatIndex === null
          || !c || c.handId !== hand.handId || c.expiresAt <= now || !this.humanPresent()
          || !to || to.seatIndex === null || to.seatIndex === meta.seatIndex) return;
        meta.tomatoCharge = null;
        this.throwTomato(meta.seatIndex, to.seatIndex, now);
        // A person who gets hit by a bot may get a laugh from another bot, never a chain.
      });
    }, reactionDelay('badBeat', this.botRng));
    this.botThrows.set(id, timer);
    return true;
  }

  /**
   * Other bots may answer an emote (or greet a newcomer): shuffled, at most `max` of them. A reply never invites
   * another reply, so there are no chains.
   */
  private inviteReplies(fromId: string, event: 'emoteReply' | 'welcome', about: string | undefined, max: number): void {
    if (max <= 0) return;
    const bots = [...this.players.values()].filter(m => m.isBot && m.profile && m.seatIndex !== null && m.playerId !== fromId);
    for (let i = bots.length - 1; i > 0; i--) {
      const j = Math.floor(this.botRng() * (i + 1));
      [bots[i], bots[j]] = [bots[j]!, bots[i]!];
    }
    let n = 0;
    for (const b of bots) {
      if (n >= max) break;
      if (this.react(b.playerId, event, fromId, undefined, about)) n++;
    }
  }

  private react(id: string, event: Reaction, targetId?: string, verify?: () => boolean, about?: string): boolean {
    const meta = this.players.get(id);
    const profile = meta?.profile;
    const hand = this.hand;
    if (this.publicCasual && meta?.seatIndex === this.classicSeat) return false;
    if (!hand || !meta || !profile || this.state.isPaused || this.reactions.has(id)
      || !this.reactionBudget.allow(profile, this.handCounter, this.now())) return false;
    const plan = planReaction(event, profile, this.botRng, about);
    if (!plan || (verify && !verify())) return false;
    const index = meta.seatIndex;
    const timer = setTimeout(() => {
      void this.enqueue(() => {
        if (this.reactions.get(id) !== timer) return;
        this.reactions.delete(id);
        if (this.hand !== hand || this.state.isPaused || index === null || meta.seatIndex !== index ||
            this.players.get(id) !== meta || !this.seatOf(meta) || meta.leavePending || meta.comp?.isAfk ||
            !this.humanPresent() || (event === 'joined' && hand.phase === 'complete')) return;
        const target = targetId ? this.players.get(targetId) : undefined;
        if (targetId && (!target || !this.seatOf(target) || target.leavePending)) return;
        const now = this.now();
        const charge = meta.tomatoCharge;
        if (plan === 'tomato' && charge && charge.handId === hand.handId && charge.expiresAt > now &&
            target && target.seatIndex !== null && target.seatIndex !== index &&
            this.reactionBudget.take(profile, this.handCounter, now, true)) {
          meta.tomatoCharge = null;
          this.throwTomato(index, target.seatIndex, now);
          return;
        }
        const emojiId = plan === 'tomato' ? 'sweat' : plan;
        if (!EMOJI_IDS.has(emojiId) || !this.reactionBudget.take(profile, this.handCounter, now, false)) return;
        meta.lastEmojiTs = now;
        this.broadcast({ type: 'emoji:broadcast', seatIndex: index, playerId: id, emojiId, ts: now });
        if (event !== 'emoteReply' && event !== 'welcome') {
          this.inviteReplies(id, 'emoteReply', emojiId, balancing.reactions.maxRepliesBot);
        }
      });
    }, reactionDelay(event, this.botRng));
    this.reactions.set(id, timer);
    return true;
  }

  private reactToResult(hand: HandState, log: HandLogEntry): void {
    const throwing = new Set<string>();
    for (const meta of this.players.values()) if (this.scheduleBotThrow(meta, hand, log)) throwing.add(meta.playerId);
    this.maybeBotShow(hand, log);
    for (const w of log.winners) this.react(w.playerId, potReaction(w.amount, hand.bigBlind));
    const board = hand.publicBoardAtLock;
    if (!board || log.revealedHands?.length !== 2 || log.winners.length !== 1) return;
    const loser = log.revealedHands.find(h => !h.isWinner);
    const winner = log.revealedHands.find(h => h.isWinner);
    if (!loser || !winner) return;
    const a = loser.cards.filter((c): c is CardCode => c !== null);
    const b = winner.cards.filter((c): c is CardCode => c !== null);
    if (!throwing.has(loser.playerId)) this.react(loser.playerId, 'badBeat', winner.playerId, () => lostAsFavorite(a, b, board));
  }

  /**
   * Fold-win: the winning bot now and then shows its cards, mostly when it bluffed or held a monster (luis,
   * 2026-12-18). Never at a showdown (cards are open there anyway), never every time.
   */
  private maybeBotShow(hand: HandState, log: HandLogEntry): void {
    if (hand.reachedShowdown || log.winners.length !== 1) return;
    const meta = this.players.get(log.winners[0]!.playerId);
    const seat = meta ? this.seatOf(meta) : null;
    if (!meta?.isBot || !seat?.serverHoleCards || seat.serverHoleCards.length !== 2) return;
    const kind = foldWinShowKind(seat.serverHoleCards, [...this.state.board]);
    const pct = kind === 'bluff' ? balancing.reactions.showBluffPct : kind === 'strong' ? balancing.reactions.showStrongPct : 0;
    if (!pct || this.botRng() * 100 >= pct) return;
    const id = meta.playerId;
    const mode = this.botRng() < 0.8 ? 'both' : 'one';
    const cardIndex = this.botRng() < 0.5 ? 0 : 1;
    const win = this.timings.showWindowMs;
    const delay = win >= 2000 ? 600 + Math.floor(this.botRng() * Math.min(1400, win - 1200)) : Math.floor(win / 3);
    const timer = setTimeout(() => {
      void this.enqueue(() => {
        if (this.botShows.get(id) !== timer) return;
        this.botShows.delete(id);
        const s = this.seatOf(meta);
        if (this.hand !== hand || this.state.isPaused || !s || !this.humanPresent()) return;
        if (!isShowWindowOpen({ handPhase: hand.phase, handId: hand.handId, showWindowHandId: this.state.showWindowHandId ?? null,
          requestedHandId: hand.handId })) return;
        this.revealCards(meta, s, hand, mode, cardIndex);
        this.broadcastState();
      });
    }, delay);
    this.botShows.set(id, timer);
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

  /**
   * 2F: the transport freed space. Lifts ONLY an 'outbox_full' halt (taken before any blinds, so no hand is
   * pending). A 'storage_error' halt holds a frozen hand and stays until an operator acts.
   */
  outboxDrained(): boolean {
    if (this.state.settlementError !== 'outbox_full' || !this.storage || this.hand) return false;
    try {
      pruneForCapacity(this.storage);
      if (outboxFull(this.storage)) return false;
    } catch (err) {
      this.logger.error('[outbox] capacity check failed', err);
      return false;
    }
    this.state.settlementError = undefined;
    this.handlePause(false);
    this.broadcastState();
    return true;
  }

  private haltSettlement(reason: NonNullable<PublicTableState['settlementError']>): void {
    this.clearPhaseTimer();
    this.handlePause(true);
    this.state.settlementError = reason;
    this.state.nextHandAt = null;
    this.broadcastState();
  }

  private tryStartHand(): boolean {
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
            this.haltSettlement('outbox_full');
            return false;
          }
        }
      } catch (err) {
        this.logger.error('[outbox] capacity check failed', err);
        this.haltSettlement('storage_error');
        return false;
      }
    }
    this.clearAutoStartTimer();
    this.clearPhaseTimer();

    this.applyPendingBlinds();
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
      if (p && ++p.hands === 1) this.react(id, 'joined');
    }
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
      // Lone player with chips behind vs. all-ins: nothing to decide once every opponent's chips are matched. The
      // chips count, not the bet to call: a big blind that is all-in for less asks nobody for the full blind.
      const own = this.state.seats[able[0]]!.playerId;
      const contribs = [...hand.contrib.values()];
      const committed = contribs.find((c) => c.playerId === own)!.committed;
      if (contribs.every((c) => c.playerId === own || c.committed <= committed)) return true;
    }
    return false;
  }

  private setTurn(seatIndex: number): void {
    this.clearTurnTimer();
    this.state.activeSeatIndex = seatIndex;
    this.state.actionSeq += 1;
    this.state.turnDeadlineTs = null;
    this.state.raiseAllowed = !this.hand!.raiseLocked.has(seatIndex) && this.ableSeatIndices().some((i) => i !== seatIndex);
    const seat = this.state.seats[seatIndex]!;
    const meta = this.players.get(seat.playerId);
    if (meta?.comp) meta.comp.hadTurnThisHand = true;
    if (meta?.autoFoldPending) {
      this.applyAction(seatIndex, 'fold', undefined, 'auto');
      return;
    }
    if (!this.state.isPaused) this.startTurnTimer();
  }

  private startTurnTimer(): void {
    this.clearTurnTimer();
    const active = this.state.activeSeatIndex !== null ? this.state.seats[this.state.activeSeatIndex] : null;
    const afk = Boolean(active && this.players.get(active.playerId)?.comp?.isAfk);
    // Competitive: an AFK seat no longer blocks the table — fast check / fold instead of the full shot clock.
    const ms = afk ? this.timings.afkFastFoldMs : this.state.config.turnTimerSec * 1000;
    this.state.turnDeadlineTs = this.now() + ms;
    const handId = this.state.handId;
    const seq = this.state.actionSeq;
    this.turnTimer = setTimeout(() => {
      void this.enqueue(() => this.onTurnTimeout(handId, seq));
    }, ms);
    this.scheduleBotTurn();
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
    // Competitive: an AFK seat whose kick is due leaves as soon as it is out of the pot.
    const meta = this.players.get(seat.playerId);
    if (meta?.comp?.pendingKick && this.seatOf(meta) && !this.isLive(seat)) void this.executeAfkKick(meta);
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
        hand.raisesThisStreet += 1;
        if (this.state.street === 'preflop') hand.preflopAggressor = seat.playerId;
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
    const actorMeta = this.players.get(seat.playerId);
    if (actorMeta?.comp) {
      if (source === 'player') {
        actorMeta.comp.actedThisHand = true;
        this.clearAfk(actorMeta); // any real action button: present again, running kick vote cancelled
      } else if (source === 'timeout') {
        actorMeta.comp.hadTimeoutThisHand = true;
      } else if (source === 'bot') {
        actorMeta.comp.actedThisHand = true;
      }
    }
    if (action === 'fold' && (source === 'player' || source === 'bot')) {
      this.maybeGrantTomato(seat, { kind: 'fold', holeCards: seat.serverHoleCards ?? [], board: [...this.state.board] });
    }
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

  /**
   * Betting is over for the hand and one live contribution stands above all others (an all-in that was not
   * fully called): that unmatched top goes straight back to its owner, as at a real table. It never enters a
   * pot, is never raked and is never a win. Folded contributions count for the level, so dead money in a real
   * side pot stays a prize. Runs once per hand; a second call finds the top already matched.
   */
  private returnUncalled(): void {
    const hand = this.hand!;
    const [high, second] = [...hand.contrib.values()].sort((a, b) => b.committed - a.committed);
    if (!high || !second || high.folded || hand.uncalledReturn) return;
    const excess = high.committed - second.committed;
    if (excess <= 0) return;
    high.committed -= excess;
    const seat = this.state.seats[high.seatIndex];
    if (seat && seat.playerId === high.playerId) {
      seat.stack += excess;
      seat.totalCommitted = Math.max(0, seat.totalCommitted - excess);
    }
    hand.uncalledReturn = { playerId: high.playerId, amount: excess };
    this.state.uncalledReturn = { handId: hand.handId, playerId: high.playerId, seatIndex: high.seatIndex, amount: excess };
    this.state.potTotal = this.committedTotal();
  }

  private endBettingRound(): void {
    const hand = this.hand!;
    this.clearTurnTimer();
    for (const seat of this.state.seats) {
      if (!seat || !hand.contrib.has(seat.playerId)) continue;
      seat.currentBet = 0;
      if (seat.status === 'active') seat.lastActionLabel = undefined;
    }
    // Only possible when nobody can bet any more (river close or runout); see returnUncalled.
    if (this.state.street === 'river' || this.ableSeatIndices().length <= 1) this.returnUncalled();
    this.state.sidePots = this.computePots();
    this.state.currentHighBet = 0;
    this.state.minRaiseTo = hand.bigBlind;
    this.state.activeSeatIndex = null;
    this.state.turnDeadlineTs = null;
    hand.lastFullRaiseSize = hand.bigBlind;
    hand.raiseLocked.clear();
    hand.toAct.clear();
    hand.raisesThisStreet = 0;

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
      this.showdown();
      return;
    }
    const handId = hand.handId;
    this.schedulePhase(this.timings.runoutStepMs, () => {
      if (this.hand?.handId !== handId || this.hand.phase !== 'runout') return;
      this.dealNextStreet();
      this.scheduleRunoutStep();
      this.broadcastState();
    });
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
      // Tabled at showdown (already face-up after an all-in runout: no second throw).
      if (!(seat.shownCardIndices && seat.shownCardIndices.length === 2)) seat.revealSeq = (seat.revealSeq ?? 0) + 1;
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
    const payouts = distributeShowdownPots(pots, scores, seatByPlayer, hand.dealerSeat, this.state.config.maxSeats,
      (potNo, playerId, chips) => hand.awards.push({ potNo, playerId, chips }));
    // Bad beats: every showdown loser whose hand qualifies earns one tomato (checked on server-side cards only).
    const won = new Map<string, number>();
    for (const p of payouts) won.set(p.playerId, (won.get(p.playerId) ?? 0) + p.amount);
    for (const c of this.liveContribs()) {
      const seat = this.state.seats[c.seatIndex];
      if (!seat || seat.playerId !== c.playerId) continue;
      this.maybeGrantTomato(seat, {
        kind: 'showdown',
        holeCards: seat.serverHoleCards ?? [],
        board: [...this.state.board],
        netResult: (won.get(c.playerId) ?? 0) - c.committed,
        potTotal,
        bigBlind: hand.bigBlind,
      });
    }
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
    if (winner && rake.netPotAfterRake > 0) hand.awards.push({ potNo: 0, playerId: winner.playerId, chips: rake.netPotAfterRake });
    this.completeHand(payouts, rake, new Map(), potTotal);
  }

  private settlement(hand: HandState, settledMs: number, rake: number): SettleInput {
    const results = [...hand.contrib.values()].map(c => {
      const { playerId } = c;
      const start = hand.starts.get(playerId)!;
      const returned = hand.uncalledReturn?.playerId === playerId ? hand.uncalledReturn.amount : 0;
      const won = hand.awards.reduce((n, a) => n + (a.playerId === playerId ? a.chips : 0), 0);
      // A folded player may already have cashed out. The current seat could belong to somebody else.
      return { ...start, playerId, committed: c.committed + returned, returned,
        endChips: start.startChips - c.committed + won, showdown: hand.reachedShowdown && !c.folded };
    });
    const exits = results.filter(r => {
      const m = this.players.get(r.playerId);
      return m?.visitId !== r.visitId || m.leavePending || m.comp?.pendingKick || (m.isBot && r.endChips === 0);
    }).map(({ playerId, visitId, endChips }) => ({ playerId, visitId, endChips, exitedMs: settledMs }));
    const context: LedgerContext = {
      v: CONTEXT_VERSION,
      instance: { roomCode: this.roomCode, tier: this.state.config.competitiveTierId ?? null,
        capacity: this.state.config.maxSeats, openedMs: this.openedMs },
      players: results.map(r => ({ id: r.playerId, kind: hand.who.get(r.playerId)?.ai ? 'ai' as const : 'human' as const,
        name: hand.names.get(r.playerId) ?? '?' })),
      visits: results.map(r => ({ id: r.visitId, playerId: r.playerId, seat: hand.contrib.get(r.playerId)!.seatIndex,
        joinedMs: Math.min(hand.who.get(r.playerId)?.joinedMs ?? hand.startedAt, hand.startedAt), startChips: r.startChips })),
    };
    return { instanceId: this.roomCode, handId: hand.handId, pool: this.ledgerPool(),
      bigBlind: hand.bigBlind, startedMs: hand.startedAt, settledMs, rake, results, awards: hand.awards, exits, context,
      stacks: Object.fromEntries(results.map(r => [r.playerId, r.endChips])) };
  }

  private completeHand(
    payouts: PayoutResult[],
    rake: RakeResult,
    handNames: Map<string, string>,
    potTotal: number
  ): void {
    const hand = this.hand!;
    const endedAt = hand.pending?.settledMs ?? this.now();
    if (this.storage) {
      // Freeze bytes across retries, even for an unknown commit outcome. Publish credits only after success.
      hand.pending ??= this.settlement(hand, endedAt, rake.rakeAmount);
      try {
        settleHand(this.storage, hand.pending, endedAt);
      } catch (err) {
        hand.settlementFailures = (hand.settlementFailures ?? 0) + 1;
        if (hand.settlementFailures >= 3) {
          this.logger.error('[settlement] halted after three failures', err);
          this.haltSettlement('storage_error');
          return;
        }
        this.logger.error('[settlement] retrying frozen hand', err);
        this.schedulePhase(3000, () => {
          if (this.hand !== hand || !hand.pending) return;
          this.completeHand(payouts, rake, handNames, potTotal);
          this.broadcastState();
        });
        return;
      }
      hand.pending = undefined;
      try { this.onSettled?.(); } catch (err) { this.logger.error('[outbox] wake failed', err); }
      if (this.handCounter % 32 === 0) {
        try { pruneDelivered(this.storage, endedAt); } catch (err) { this.logger.error('[outbox] prune', err); }
      }
    }
    this.expireStaleTomatoes(hand.handId);

    // The unmatched top was already handed back when betting closed (returnUncalled), so every payout here is a
    // contested pot share. winnerNet: payout minus what the player left in the pots.
    const uncalledReturn = hand.uncalledReturn;
    const winnerNet: Record<string, number> = {};
    const winners: HandLogEntry['winners'] = [];
    for (const p of payouts) {
      if (p.amount <= 0) continue;
      const c = hand.contrib.get(p.playerId);
      const seat = c ? this.state.seats[c.seatIndex] : null;
      if (seat && seat.playerId === p.playerId) {
        seat.stack += p.amount;
        if (!hand.reachedShowdown) seat.lastActionLabel = `Gewinnt ${p.amount}`;
      }
      winnerNet[p.playerId] = p.amount - (c?.committed ?? 0);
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
    // Winner hand cards for the ledger: only what was tabled at the showdown (a fold-win reveals nothing here;
    // Show One / Show Both add cards later in handleShowCards).
    const revealedHoleCards: Record<string, Array<CardCode | null>> = {};
    if (hand.reachedShowdown) {
      for (const w of winners) {
        const c = hand.contrib.get(w.playerId);
        const seat = c ? this.state.seats[c.seatIndex] : null;
        if (seat && seat.playerId === w.playerId && seat.serverHoleCards && seat.serverHoleCards.length === 2) {
          revealedHoleCards[w.playerId] = [...seat.serverHoleCards];
        }
      }
    }
    // All hands tabled at the showdown (winners and losers). Folded seats are never part of liveContribs.
    const revealedHands: LastHandRevealedHand[] = [];
    if (hand.reachedShowdown) {
      const winnerIds = new Set(winners.map((w) => w.playerId));
      for (const c of this.liveContribs()) {
        const seat = this.state.seats[c.seatIndex];
        if (!seat || seat.playerId !== c.playerId || !seat.serverHoleCards || seat.serverHoleCards.length !== 2) continue;
        const label = handNames.get(c.playerId);
        revealedHands.push({
          seatIndex: c.seatIndex,
          playerId: c.playerId,
          playerName: hand.names.get(c.playerId) ?? seat.name,
          cards: [...seat.serverHoleCards],
          isWinner: winnerIds.has(c.playerId),
          ...(label ? { handRankLabel: label } : {}),
        });
      }
      revealedHands.sort(byWinnerThenSeat);
    }
    this.state.lastHandLog = {
      handId: hand.handId,
      timestamp: endedAt,
      summary,
      sawFlop: hand.sawFlop,
      rakeCollected: rake.rakeAmount,
      winners,
      winnerNet,
      ...(uncalledReturn ? { uncalledReturn } : {}),
      board,
      ...(Object.keys(revealedHoleCards).length ? { revealedHoleCards } : {}),
      ...(revealedHands.length ? { revealedHands } : {}),
      actions,
    };

    this.reactToResult(hand, this.state.lastHandLog);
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
      ...(uncalledReturn ? { uncalledReturn } : {}),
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
    this.applyPendingBlinds();

    const handId = hand.handId;
    const hold = hand.reachedShowdown ? this.timings.showdownHoldMs : this.timings.showWindowMs;
    this.updateCompetitiveAfterHand(hand);
    this.state.rabbitHuntCards = [];
    // Rabbit hunt is a casual feature only: competitive tables never offer it.
    this.state.canDealerRevealRemainingBoard = !this.isCompetitive() && this.state.board.length < 5;
    this.state.showWindowHandId = handId;
    this.schedulePostHand(handId, hold);
  }

  /** (Re)starts the post-hand window and publishes when it ends (null while the table is paused). */
  private schedulePostHand(handId: string, ms: number): void {
    this.schedulePhase(ms, () => this.finishHand(handId));
    this.state.nextHandAt = this.phaseRemainingMs === null && this.phaseTask ? this.phaseTask.dueAt : null;
  }

  /** Clears the table after the show/showdown window and deals the next hand if appropriate. */
  private async finishHand(handId: string): Promise<void> {
    if (!this.hand || this.hand.handId !== handId) return;
    const finished = this.hand;
    this.cancelReactions();
    this.hand = null;
    // Players who left while all-in / during the runout are vacated now, with their final stack.
    const cashOuts: Array<{ playerId: string; amount: number }> = [];
    for (const meta of [...this.players.values()]) {
      if (meta.leavePending && meta.comp && !meta.isBot) {
        cashOuts.push({ playerId: meta.playerId, amount: this.settleCompetitiveExit(meta, meta.comp.exitReason ?? 'leave') });
      } else if (meta.leavePending) {
        const amount = this.vacateSeat(meta);
        if (!meta.isBot) cashOuts.push({ playerId: meta.playerId, amount });
      } else if (meta.comp?.pendingKick && this.seatOf(meta)) {
        // Grace period ran out during the hand: removed now that the hand is over.
        if (meta.isBot) this.retireSim(meta);
        else cashOuts.push({ playerId: meta.playerId, amount: this.settleCompetitiveExit(meta, 'afk_kick') });
      }
    }
    if (cashOuts.length) this.ensureHost();
    for (const seat of this.state.seats) {
      if (!seat) continue;
      const meta = this.players.get(seat.playerId)!;
      seat.serverHoleCards = null;
      seat.shownCardIndices = undefined;
      seat.revealSeq = undefined;
      seat.lastActionLabel = undefined;
      seat.currentBet = 0;
      seat.totalCommitted = 0;
      seat.status = this.idleStatus(seat, meta);
    }
    // Human reservations take precedence. Only seats actually dealt in may finish a session.
    await this.processSeatReservations();
    let left = 0;
    for (const id of finished.contrib.keys()) {
      const meta = this.players.get(id);
      if (!meta?.profile) continue;
      const seat = this.seatOf(meta);
      if (!seat) continue;
      const stack = seat.stack + meta.pendingStackGrant;
      if (this.isOpenTable()) {
        const leaves = guestLeaves({ hands: meta.profile.hands, handLimit: meta.profile.handLimit, stack,
          startingStack: this.state.config.startingStack, rebuys: meta.rebuyCount }, this.botRng);
        // Never a whole group at once: whoever else has played long enough gets up after one of the next hands.
        if (leaves && (stack <= 0 || left === 0)) {
          if (stack > 0) left += 1;
          this.retireSim(meta);
        }
        continue;
      }
      // Custom private games can start above 250 BB. Do not churn every seat after one hand.
      if (shouldLeave(meta.profile, this.now(), stack, finished.bigBlind, meta.totalBuyIn)) this.retireSim(meta);
    }
    if (this.isPublic()) this.releaseAbsentSeats();
    this.rebuyBustedBots();
    this.syncBotSeats();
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
      rabbitHuntCards: [],
      uncalledReturn: null,
      canDealerRevealRemainingBoard: false,
      nextHandAt: null,
      showWindowHandId: null,
    });
    if (this.autoDeal && !this.state.isPaused) this.tryStartHand();
    this.broadcastState();
    for (const c of cashOuts) await this.cashOut(c.playerId, c.amount);
  }

  /* ------------------------------------- show / muck -------------------------------------- */

  private handleShowCards(
    connId: string,
    meta: PlayerMeta,
    msg: Extract<ClientMessage, { type: 'game:showCards' }>
  ): void {
    const hand = this.hand;
    const seat = this.seatOf(meta);
    // Strict guard: only the hand that just ended, only inside its post-hand window. A late click from the previous
    // hand (handId mismatch) or any click while a hand is dealt / being played never reveals a card.
    const allowed = isShowWindowOpen({
      handPhase: hand?.phase ?? null,
      handId: hand?.handId ?? null,
      showWindowHandId: this.state.showWindowHandId ?? null,
      requestedHandId: msg.handId,
    });
    if (!hand || !allowed || !seat || !hand.contrib.has(meta.playerId)) {
      this.sendError(connId, 'SHOW_NOT_ALLOWED', 'Karten zeigen ist gerade nicht möglich.');
      return;
    }
    if (msg.mode === 'none') return; // muck: nothing revealed
    this.revealCards(meta, seat, hand, msg.mode, msg.cardIndex ?? 0);
  }

  /** Puts the chosen hole card(s) on the felt and into the ledger. Callers have checked the show window. */
  private revealCards(meta: PlayerMeta, seat: ServerSeatState, hand: HandState, mode: 'both' | 'one', cardIndex: number): void {
    if (!seat.serverHoleCards || seat.serverHoleCards.length !== 2) return;
    const add = mode === 'both' ? [0, 1] : [cardIndex];
    const merged = new Set([...(seat.shownCardIndices ?? []), ...add]);
    if (merged.size === (seat.shownCardIndices?.length ?? 0)) return; // already on the felt
    seat.shownCardIndices = [...merged].sort((a, b) => a - b);
    seat.revealSeq = (seat.revealSeq ?? 0) + 1; // broadcast to every client: throw the new card(s) onto the table
    // Ledger "Letzte Hand": a winner who shows after a fold-win gets exactly the shown card(s) in the log.
    const log = this.state.lastHandLog;
    if (log && log.handId === hand.handId) {
      const shown = seat.shownCardIndices;
      const cards = seat.serverHoleCards;
      const visible = [0, 1].map((i) => (shown.includes(i) ? cards[i] ?? null : null));
      const isWinner = log.winners.some((w) => w.playerId === meta.playerId);
      if (isWinner) {
        const had = log.revealedHoleCards?.[meta.playerId];
        log.revealedHoleCards = { ...log.revealedHoleCards, [meta.playerId]: visible.map((c, i) => c ?? had?.[i] ?? null) };
      }
      // Every player who shows (winner, loser or folded) joins the ledger's revealed hands with exactly the shown card(s).
      const hands = (log.revealedHands ?? []).filter((r) => r.playerId !== meta.playerId);
      const prev = log.revealedHands?.find((r) => r.playerId === meta.playerId);
      hands.push({
        ...prev,
        seatIndex: seat.seatIndex,
        playerId: meta.playerId,
        playerName: prev?.playerName ?? hand.names.get(meta.playerId) ?? seat.name,
        cards: visible.map((c, i) => c ?? prev?.cards[i] ?? null),
        isWinner,
      });
      log.revealedHands = hands.sort(byWinnerThenSeat);
      if (shownBluff(log, meta.playerId)) {
        for (const id of hand.contrib.keys()) if (id !== meta.playerId) this.react(id, 'bluffShown', meta.playerId);
      }
    }
  }

  /* ------------------------------------- rabbit hunt -------------------------------------- */

  /**
   * "Letzte Karten aufdecken": the player on the dealer seat of a hand that ended early may reveal, once, the
   * community cards that would have come. Cards come from the hand's real remaining deck (server-only until now)
   * in deal order. Pot, winners, `board` and `lastHandLog.board` stay untouched; the post-hand window restarts
   * once so every client sees the reveal before the next hand.
   */
  private handleRevealRemainingBoard(connId: string, meta: PlayerMeta): void {
    const hand = this.hand;
    const reject = (message: string) => this.sendError(connId, 'REVEAL_NOT_ALLOWED', message);
    if (!hand || hand.phase !== 'complete') return reject('Aufdecken geht erst, wenn die Hand vorbei ist.');
    if (this.state.board.length >= 5) return reject('Das Board liegt schon komplett.');
    if ((this.state.rabbitHuntCards?.length ?? 0) > 0 || !this.state.canDealerRevealRemainingBoard) {
      return reject('Die Karten wurden in dieser Hand schon aufgedeckt.');
    }
    const dealerSeat = this.state.seats[hand.dealerSeat];
    if (!dealerSeat || dealerSeat.playerId !== meta.playerId || meta.seatIndex !== hand.dealerSeat) {
      return reject('Nur der Spieler mit dem Dealer-Button darf aufdecken.');
    }
    const cards = drawRabbitHuntCards(hand.deck, this.state.board.length);
    if (cards.length !== 5 - this.state.board.length) return reject('Aufdecken ist gerade nicht möglich.');
    this.state.rabbitHuntCards = cards;
    this.state.canDealerRevealRemainingBoard = false;
    this.state.actionSeq += 1;
    const hold = Math.max(this.timings.showWindowMs, this.timings.rabbitHuntHoldMs);
    this.schedulePostHand(hand.handId, hold);
  }

  /* ------------------------------------- competitive -------------------------------------- */

  private isCompetitive(): boolean {
    return this.state.config.mode === 'competitive' && Boolean(this.state.config.competitiveTierId);
  }

  private competitiveTier(): CompetitiveTier | null {
    const id = this.state.config.competitiveTierId;
    return this.state.config.mode === 'competitive' && id ? getTier(id) : null;
  }

  private newCompTrack(buyIn: number, strikesInLast24h: number, currentRp: number): CompetitiveTrack {
    return {
      buyInTotal: buyIn,
      activeHands: 0,
      consecutiveTimeoutHands: 0,
      isAfk: false,
      kickVotes: new Set(),
      graceDeadlineAt: null,
      pendingKick: false,
      actedThisHand: false,
      hadTurnThisHand: false,
      hadTimeoutThisHand: false,
      strikesInLast24h,
      currentRp,
      exitReason: null,
      graceTimer: null,
      disconnectTimer: null,
      voteTimers: [],
    };
  }

  private clearCompTimers(meta: PlayerMeta): void {
    const c = meta.comp;
    if (!c) return;
    if (c.graceTimer) clearTimeout(c.graceTimer);
    if (c.disconnectTimer) clearTimeout(c.disconnectTimer);
    for (const t of c.voteTimers) clearTimeout(t);
    c.graceTimer = null;
    c.disconnectTimer = null;
    c.voteTimers = [];
  }

  /** Random simulated buy-in between the tier's min and max, in whole big blinds. */
  private randomSimBuyIn(tier: CompetitiveTier): number {
    const steps = Math.floor((tier.maxBuyIn - tier.minBuyIn) / tier.bigBlind);
    const k = Math.min(steps, Math.floor(this.botRng() * (steps + 1)));
    return tier.minBuyIn + k * tier.bigBlind;
  }

  /**
   * Seat for a joining competitive player: the requested chair if free, else any free chair, else a simulated
   * opponent's chair (taken over at once between hands, reserved while it holds cards). -1 = table full of humans.
   */
  private pickCompetitiveSeat(requested: number): number {
    const n = this.state.config.maxSeats;
    const inRange = (i: number) => Number.isInteger(i) && i >= 0 && i < n;
    const free = (i: number) => !this.state.seats[i] && !this.reservedSeats.has(i) && !this.matchHeld(i);
    const simSeat = (i: number) => this.isBotSeat(i) && !this.seatReservations.has(i) && !this.reservedSeats.has(i);
    const idleSim = (i: number) => simSeat(i) && !this.isParticipant(this.state.seats[i]!);
    const all = Array.from({ length: n }, (_, i) => i);
    for (const test of [free, idleSim, simSeat]) {
      if (inRange(requested) && test(requested)) return requested;
      const hit = all.find(test);
      if (hit !== undefined) return hit;
    }
    return -1;
  }

  /* ------------------------------ public tables (matchmaker, 2B) ------------------------------ */

  private match: MatchListener | null;
  /**
   * Pool fixed by a matchmaker code (`COMP-<TIER>-M<P|R>…`) from construction on (Codex R11). Such a room never
   * runs the local arrival timer: only the matchmaker seats simulated opponents, and never on a ranked table.
   */
  private readonly codePool: 'practice' | 'ranked' | null;

  /** The pool written into every settlement: the code's pool if it has one, never a later RPC's guess. */
  private ledgerPool(): 'practice' | 'ranked' {
    return this.codePool ?? this.match?.pool ?? 'practice';
  }

  private regulars: RegularNameClient | null = null;
  /** Regulars leased for this room but not seated yet. */
  private regularPool: string[] = [];
  private regularFetch: Promise<void> | null = null;
  private regularTimer: ReturnType<typeof setInterval> | null = null;
  private regularIdleTimer: ReturnType<typeof setTimeout> | null = null;

  /** The last viewer left: give the regulars back soon, so they can sit at a table someone is watching. */
  private scheduleRegularIdleCheck(): void {
    if (this.regularIdleTimer) return;
    this.regularIdleTimer = setTimeout(() => {
      this.regularIdleTimer = null;
      void this.renewRegulars();
    }, REGULAR_IDLE_MS);
  }

  /** Only unmarked bots (public tables, competitive practice) represent players; explicit BOT seats stay generated. */
  private usesRegulars(): boolean {
    return this.isPublic() || (this.isCompetitive() && this.ledgerPool() !== 'ranked');
  }

  /**
   * Worker: connect the lease client. Call `prepareRegulars` before a connection is accepted so the first bots a
   * person sees can already be regulars. A CLUB room learns only from its setup whether it is public, so it keeps
   * the client and leaves it unused while private.
   */
  attachRegulars(client: RegularNameClient): void {
    if (this.regulars || (this.isCompetitive() && !this.usesRegulars())) return;
    this.regulars = client;
  }

  /** TEST/DEBUG ONLY — regulars leased but not seated yet. */
  debugRegularPool(): string[] {
    return [...this.regularPool];
  }

  private seatedRegularBots(): PlayerMeta[] {
    return [...this.players.values()].filter(m => m.isBot && m.seatIndex !== null && isRegularName(m.name));
  }

  private usedNameKeys(): Set<string> {
    const used = new Set<string>();
    for (const m of this.players.values()) used.add(nameKeyOf(m.name));
    // Names still standing in the ledger (departed rows) stay reserved too: one name = one ledger row.
    for (const d of this.departed.values()) used.add(d.nameKey);
    return used;
  }

  /**
   * Renews the names of seated regulars and tops up the pool. A seated regular whose lease went to another room
   * (this room was idle) leaves: at once when it holds no cards, else after its hand.
   */
  async prepareRegulars(): Promise<void> {
    const client = this.regulars;
    if (!client || !this.usesRegulars()) return;
    if (!this.regularTimer) this.regularTimer = setInterval(() => void this.renewRegulars(), REGULAR_RENEW_MS);
    await this.renewRegulars(true);
    await this.topUpRegulars();
  }

  private async renewRegulars(force = false): Promise<void> {
    const client = this.regulars;
    if (!client || !this.usesRegulars()) return;
    const seated = this.seatedRegularBots();
    if (!force && !this.hasAudience() && !this.humanSeatedCount()) {
      // Nobody watches: give the names back so they can play elsewhere. prepareRegulars renews on the next visit.
      client.release([...this.regularPool, ...seated.map(m => m.name)]);
      this.regularPool = [];
      if (this.regularTimer) clearInterval(this.regularTimer);
      this.regularTimer = null;
      return;
    }
    const names = [...this.regularPool, ...seated.map(m => m.name)];
    if (!names.length) return;
    let kept: string[];
    try { kept = await client.renew(names); } catch { return; } // directory unreachable: keep going, retry later
    const keep = new Set(kept.map(n => n.toLowerCase()));
    this.regularPool = this.regularPool.filter(n => keep.has(n.toLowerCase()));
    await this.enqueue(() => {
      let changed = false;
      for (const meta of this.seatedRegularBots()) {
        if (keep.has(meta.name.toLowerCase()) || meta.leavePending) continue;
        const seat = this.seatOf(meta);
        if (seat && this.hand && this.isParticipant(seat)) {
          meta.leavePending = true;
          meta.sitOutRequested = true;
        } else {
          this.removeBot(meta);
          changed = true;
        }
      }
      if (changed) this.broadcastState();
    });
  }

  private topUpRegulars(): Promise<void> {
    const client = this.regulars;
    if (!client || !this.usesRegulars()) return Promise.resolve();
    if (this.regularFetch) return this.regularFetch;
    const want = REGULAR_POOL - this.regularPool.length;
    if (want <= 0) return Promise.resolve();
    const exclude = [...this.usedNameKeys(), ...this.regularPool.map(n => n.toLowerCase())];
    this.regularFetch = client.lease(want, exclude)
      .then(names => {
        const used = this.usedNameKeys();
        const back: string[] = [];
        for (const n of names) (used.has(nameKeyOf(n)) || this.regularPool.includes(n) ? back : this.regularPool).push(n);
        if (back.length) client.release(back);
      })
      .catch(() => { /* directory unreachable: generated names only until the next try */ })
      .finally(() => { this.regularFetch = null; });
    return this.regularFetch;
  }

  private releaseRegular(name: string): void {
    if (this.regulars && isRegularName(name)) this.regulars.release([name]);
  }

  /** The directory adopts this room (first hold). From then on it owns arrivals; the local 2A timer stops. */
  attachMatchmaker(listener: MatchListener): void {
    if (this.match) return;
    if (this.codePool && listener.pool !== this.codePool) {
      this.logger.error(`[${this.roomCode}] matchmaker pool ${listener.pool} contradicts code pool ${this.codePool}`);
      return;
    }
    this.match = listener;
    this.cancelArrivals();
  }
  /** Chairs the matchmaker holds for a person on the way in (seatIndex -> hold). Expire on their own clock. */
  private readonly matchHolds = new Map<number, { reservationId: string; playerId: string; expiresAt: number }>();
  /** Fingerprint of the last report the directory CONFIRMED ('' = none or the last one failed). */
  private lastMatchReport = '';
  private lastMatchReportAt = 0;
  private matchReportInflight: string | null = null;
  private matchReportFailures = 0;
  private matchReportRetry: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  private matchHeld(seatIndex: number): boolean {
    const h = this.matchHolds.get(seatIndex);
    if (h && this.now() >= h.expiresAt) this.matchHolds.delete(seatIndex);
    return this.matchHolds.has(seatIndex);
  }

  private chairFree(i: number): boolean {
    // A halted table (settlementError) deals no more hands: the matchmaker must not seat anybody here.
    if (this.state.settlementError) return false;
    return !this.state.seats[i] && !this.reservedSeats.has(i) && !this.seatReservations.has(i) && !this.matchHeld(i);
  }

  /** Matchmaker: hold a free chair. Refused when anybody sits there or another hold is still valid. */
  matchHold(h: { reservationId: string; playerId: string; seatIndex: number; expiresAt: number }): boolean {
    if (!Number.isInteger(h.seatIndex) || h.seatIndex < 0 || h.seatIndex >= this.state.config.maxSeats) return false;
    if (!this.chairFree(h.seatIndex) || h.expiresAt <= this.now()) return false;
    this.matchHolds.set(h.seatIndex, { reservationId: h.reservationId, playerId: h.playerId, expiresAt: h.expiresAt });
    return true;
  }

  matchRelease(reservationId: string): void {
    for (const [i, h] of this.matchHolds) if (h.reservationId === reservationId) this.matchHolds.delete(i);
  }

  /** Free chairs in seat order (not held, not reserved, nobody sitting). */
  matchFreeSeats(): number[] {
    return Array.from({ length: this.state.config.maxSeats }, (_, i) => i).filter((i) => this.chairFree(i));
  }

  /**
   * Matchmaker: add up to `count` simulated opponents (practice tables only), never past the target of occupied
   * chairs, so one chair stays free for a person joining at once. Returns how many sat down.
   */
  async matchFill(count: number): Promise<number> {
    if (!this.isCompetitive() || this.state.settlementError || this.humanSeatedCount() === 0 || this.ledgerPool() === 'ranked') return 0;
    let added = 0;
    await this.enqueue(() => {
      const target = balancing.publicTable.target;
      for (const i of this.matchFreeSeats()) {
        const occupied = this.state.seats.filter(Boolean).length + this.matchHolds.size;
        if (added >= count || occupied >= target) break;
        this.addBot(i);
        added += 1;
      }
      if (added) {
        this.autoDeal = true;
        this.scheduleAutoStart();
        this.broadcastState();
      }
    });
    return added;
  }

  /**
   * Matchmaker: a person waits for this full table. One simulated opponent leaves: at once if it holds no cards,
   * otherwise right after its hand. Returns the chair that becomes free, or -1.
   */
  matchReleaseSim(): number {
    if (this.state.settlementError) return -1;
    const sims = [...this.players.values()].filter((m) => m.isBot && m.seatIndex !== null && !m.leavePending);
    const idle = sims.find((m) => !this.isParticipant(this.state.seats[m.seatIndex!]!));
    const pick = idle ?? sims[0];
    if (!pick || pick.seatIndex === null) return -1;
    const seatIndex = pick.seatIndex;
    if (idle) {
      this.removeBot(pick);
      this.broadcastState();
    } else {
      pick.leavePending = true;
      pick.sitOutRequested = true;
    }
    return seatIndex;
  }

  matchReport(): RoomReport {
    const humans = [...this.players.values()].filter((m) => !m.isBot && m.seatIndex !== null);
    return {
      humans: humans.length,
      sims: [...this.players.values()].filter((m) => m.isBot && m.seatIndex !== null && !m.leavePending).length,
      humanRatings: humans.map((m) => m.comp?.currentRp ?? 1200),
      handRunning: Boolean(this.hand && this.hand.phase !== 'complete'),
      handEndsAt: this.state.nextHandAt ?? null,
    };
  }

  /**
   * Codex re-review W4: deduplicate only CONFIRMED reports. A report in flight is not sent twice; a failed one
   * is retried with backoff (1 s, 2 s ... 30 s) and always carries the newest state. A confirmed state is also
   * re-sent after MATCH_REPORT_REFRESH_MS on the next broadcast, so a directory that lost its memory re-learns
   * an unchanged table. No local sim fallback: ranked tables stay human-only.
   */
  private reportToMatchmaker(retry = false): void {
    if (!this.match) return;
    if (retry) this.matchReportRetry = null;
    const r = this.matchReport();
    const fp = JSON.stringify([r.humans, r.sims, r.humanRatings, r.handRunning]);
    const fresh = this.now() - this.lastMatchReportAt < MATCH_REPORT_REFRESH_MS;
    if (!retry && ((fp === this.lastMatchReport && fresh) || fp === this.matchReportInflight)) return;
    if (!retry && this.matchReportRetry) return; // a retry is due soon and sends the newest state
    this.matchReportInflight = fp;
    let sent: void | Promise<unknown>;
    try {
      sent = this.match.report(r);
    } catch (err) {
      sent = Promise.reject(err);
    }
    Promise.resolve(sent).then(() => {
      if (this.matchReportInflight === fp) this.matchReportInflight = null;
      this.lastMatchReport = fp;
      this.lastMatchReportAt = this.now();
      this.matchReportFailures = 0;
    }, () => {
      if (this.matchReportInflight === fp) this.matchReportInflight = null;
      this.lastMatchReport = '';
      this.matchReportFailures += 1;
      if (this.matchReportRetry || this.disposed) return;
      const wait = Math.min(MATCH_REPORT_RETRY_CAP_MS, 1000 * 2 ** Math.min(this.matchReportFailures - 1, 5));
      this.matchReportRetry = setTimeout(() => this.reportToMatchmaker(true), wait);
    });
  }

  // Local seat lifecycle only. No cross-room search, queue or skill matching.
  private readonly coolingSeats = new Set<number>();
  private arrivalTimer: ReturnType<typeof setTimeout> | null = null;
  private firstJoinAt: number | null = null;

  /** Public table of a player: current demand (redrawn every few dozen hands), and whether a second guest follows. */
  private crowd: Crowd | null = null;
  private crowdPair = false;

  private crowdNow(): Crowd {
    if (!this.crowd || this.handCounter >= this.crowd.redrawAtHand) {
      this.crowd = drawCrowd(this.state.config.maxSeats, this.now(), this.handCounter, this.botRng);
    }
    return this.crowd;
  }

  private cancelArrivals(): void {
    if (this.arrivalTimer !== null) clearTimeout(this.arrivalTimer);
    this.arrivalTimer = null;
    this.firstJoinAt = null;
    this.coolingSeats.clear();
  }

  private freeArrivalSeat(): number {
    if (this.isOpenTable()) {
      // The first guest comes once somebody sits; after that the table lives on while anyone is there.
      if (!this.autoDeal || this.state.seats.filter(Boolean).length >= this.crowdNow().target) return -1;
      const free = this.state.seats.flatMap((s, i) => (!s && !this.reservedSeats.has(i) && !this.seatReservations.has(i) ? [i] : []));
      return free.length ? choose(free, this.botRng) : -1;
    }
    if (this.publicCasual && this.state.seats.filter(Boolean).length >= balancing.publicTable.target) return -1;
    return this.state.seats.findIndex((s, i) => !s && !this.reservedSeats.has(i) && !this.matchHeld(i) &&
      !this.seatReservations.has(i) && (this.isCompetitive() || this.publicCasual || this.coolingSeats.has(i)));
  }

  private humanPresent(): boolean {
    if (this.isPublic()) return this.hasAudience();
    return [...this.players.values()].some(p => !p.isBot && p.seatIndex !== null && p.connIds.size > 0 && !p.leavePending);
  }

  private scheduleArrival(): void {
    // Public tables: the matchmaker decides arrivals (matchFill); no second, local refill timer for the same chair.
    // A matchmaker code owns its arrivals even before the first RPC attached the listener (Codex R11).
    if (this.match || this.codePool) return;
    if (this.arrivalTimer !== null || this.state.isPaused || !this.humanPresent() || this.freeArrivalSeat() < 0) return;
    const { fresh, fillSeconds } = balancing.publicTable;
    const count = this.state.seats.filter(Boolean).length;
    const now = this.now();
    this.firstJoinAt ??= now;
    let delay = between(fillSeconds, this.botRng) * 1000;
    if (this.isCompetitive() && this.handCounter === 0 && count <= 2) {
      const window = count === 1 ? fresh.secondAtSeconds : fresh.thirdAtSeconds;
      delay = Math.max(0, this.firstJoinAt + between(window, this.botRng) * 1000 - now);
    } else if ((this.isCompetitive() || this.publicCasual) && count >= 3 && !this.coolingSeats.size) {
      delay = between(fresh.furtherGapSeconds, this.botRng) * 1000;
    }
    if (this.isOpenTable()) {
      delay = this.crowdPair ? pairDelayMs(this.botRng)
        : arrivalDelayMs(this.crowdNow(), count, this.state.config.maxSeats, this.handCounter, this.botRng);
      this.crowdPair = false;
    }
    const timer = setTimeout(() => {
      void this.enqueue(() => {
        if (this.arrivalTimer !== timer) return;
        this.arrivalTimer = null;
        if (!this.humanPresent() || this.state.isPaused ||
            (!this.isCompetitive() && !this.isOpenTable() && !this.state.config.fillEmptySeatsWithBots)) return;
        // A person may have taken the original chair while this callback was pending.
        const index = this.freeArrivalSeat();
        if (index < 0) return;
        this.addBot(index);
        if (this.isOpenTable()) this.crowdPair = followsClosely(this.state.seats.filter(Boolean).length, this.botRng);
        this.syncBotSeats();
        this.broadcastState();
      });
    }, this.timings.botArrivalMs ?? delay);
    this.arrivalTimer = timer;
  }

  private syncSimulatedOpponents(): void {
    if (this.humanSeatedCount() === 0 && this.seatReservations.size === 0 && !(this.autoDeal && this.hasAudience())) {
      // Nobody real at the table any more: the simulated opponents leave too (no bots-only table).
      for (const meta of [...this.players.values()]) {
        if (!meta.isBot) continue;
        const seat = this.seatOf(meta);
        if (seat && this.hand && this.isLive(seat)) {
          meta.leavePending = true;
          meta.sitOutRequested = true;
        } else {
          this.removeBot(meta);
        }
      }
      this.cancelArrivals();
      this.cancelReactions();
      return;
    }
    for (const meta of this.players.values()) {
      if (meta.isBot && meta.leavePending && !meta.comp?.pendingKick) {
        meta.leavePending = false;
        meta.sitOutRequested = false;
      }
    }
    if (this.codePool) {
      // Matchmaker table: arrivals only through matchFill (never on ranked), no local fill.
    } else if (this.timings.botArrivalMs === 0) {
      for (let i = this.freeArrivalSeat(); i >= 0; i = this.freeArrivalSeat()) this.addBot(i);
    } else this.scheduleArrival();
    this.autoDeal = true;
    this.scheduleAutoStart();
  }

  private retireSim(meta: PlayerMeta): void {
    const seatIndex = meta.seatIndex;
    this.removeBot(meta);
    if (seatIndex !== null) this.coolingSeats.add(seatIndex);
  }

  /** Players who count for kick majorities and the "< 3 active players" exception: seated, present, not AFK. */
  private activeNonAfkPlayerIds(exceptPlayerId: string | null = null): string[] {
    const out: string[] = [];
    for (const seat of this.state.seats) {
      if (!seat || seat.playerId === exceptPlayerId) continue;
      const meta = this.players.get(seat.playerId);
      if (!meta || meta.comp?.isAfk || meta.sitOutRequested || meta.leavePending) continue;
      if (!meta.isBot && meta.connIds.size === 0) continue;
      out.push(seat.playerId);
    }
    return out;
  }

  private publicCompState(meta: PlayerMeta, currentStack: number): NonNullable<ServerSeatState['competitive']> {
    const c = meta.comp!;
    const tier = this.competitiveTier()!;
    const required = tier.requiredActiveHands;
    const eligibleVoters = this.activeNonAfkPlayerIds(meta.playerId).length;
    return {
      sessionBuyInTotal: c.buyInTotal,
      activeHandsPlayed: c.activeHands,
      requiredActiveHands: required,
      commitmentFulfilled: c.activeHands >= required,
      escrowRp: meta.isBot ? 0 : calculateSessionRpDelta(currentStack - c.buyInTotal, tier.bigBlind, tier),
      consecutiveTimeoutHands: c.consecutiveTimeoutHands,
      isAfk: c.isAfk,
      canVoteKick: c.isAfk && !c.pendingKick,
      kickVotes: [...c.kickVotes],
      kickVotesNeeded: kickVotesNeeded(eligibleVoters),
      afkGraceDeadlineAt: c.graceDeadlineAt,
      pendingAfkKick: c.pendingKick,
    };
  }

  /** End of a hand: active-hand counter (own decisions only) and the AFK streak of every dealt-in seat. */
  private updateCompetitiveAfterHand(hand: HandState): void {
    if (!this.isCompetitive()) return;
    for (const contrib of hand.contrib.values()) {
      const meta = this.players.get(contrib.playerId);
      const c = meta?.comp;
      if (!meta || !c) continue;
      if (!meta.isBot) {
        // A hand counts when the player decided themselves — or the hand never reached them (walk) while present.
        // Any shot-clock timeout in the hand makes it a non-counting hand.
        const counted = !c.hadTimeoutThisHand && !c.isAfk && (c.actedThisHand || !c.hadTurnThisHand);
        if (counted) c.activeHands += 1;
      }
      if (meta.isBot && c.isAfk) continue; // simulated AFK opponents stay AFK (test helper)
      if (!c.hadTurnThisHand) continue; // a hand that never reached the seat neither extends nor resets the streak
      c.consecutiveTimeoutHands = nextTimeoutHands(c.consecutiveTimeoutHands, c.hadTimeoutThisHand);
      if (c.consecutiveTimeoutHands >= AFK_TIMEOUT_HANDS && !c.isAfk) this.markAfk(meta);
    }
  }

  private markAfk(meta: PlayerMeta): void {
    const c = meta.comp!;
    c.consecutiveTimeoutHands = Math.max(c.consecutiveTimeoutHands, AFK_TIMEOUT_HANDS);
    c.isAfk = true;
    // Already on the clock: switch to the fast fold right away.
    const seat = this.seatOf(meta);
    if (seat && this.hand?.phase === 'betting' && this.state.activeSeatIndex === seat.seatIndex && !this.state.isPaused) {
      this.startTurnTimer();
    }
  }

  /** "Ich bin da" or any real action: AFK state, kick vote and grace period are cleared. */
  private clearAfk(meta: PlayerMeta): void {
    const c = meta.comp;
    if (!c) return;
    c.consecutiveTimeoutHands = 0;
    c.isAfk = false;
    c.kickVotes.clear();
    c.graceDeadlineAt = null;
    c.pendingKick = false;
    if (c.graceTimer) clearTimeout(c.graceTimer);
    c.graceTimer = null;
    for (const t of c.voteTimers) clearTimeout(t);
    c.voteTimers = [];
  }

  private handleConfirmPresence(meta: PlayerMeta): void {
    if (!meta.comp) return;
    const wasAfk = meta.comp.isAfk;
    this.clearAfk(meta);
    const seat = this.seatOf(meta);
    // Back on the clock with the full shot clock if it is the player's turn right now.
    if (wasAfk && seat && this.hand?.phase === 'betting' && this.state.activeSeatIndex === seat.seatIndex && !this.state.isPaused) {
      this.startTurnTimer();
    }
  }

  private handleVoteKick(connId: string, voter: PlayerMeta, targetSeatIndex: number): void {
    const target = targetSeatIndex >= 0 && targetSeatIndex < this.state.seats.length ? this.state.seats[targetSeatIndex] : null;
    const targetMeta = target ? this.players.get(target.playerId) : undefined;
    if (!target || !targetMeta?.comp || targetMeta === voter) {
      this.sendError(connId, 'BAD_KICK_TARGET', 'Diesen Platz kannst du nicht melden.');
      return;
    }
    if (!targetMeta.comp.isAfk) {
      this.sendError(connId, 'NOT_AFK', 'Nur abwesende Spieler können entfernt werden.');
      return;
    }
    if (voter.comp?.isAfk) {
      this.sendError(connId, 'VOTER_AFK', 'Bestätige zuerst, dass du da bist.');
      return;
    }
    if (targetMeta.comp.pendingKick || targetMeta.comp.kickVotes.has(voter.playerId)) return;
    this.addKickVote(targetMeta, voter.playerId);
    // Test phase: the simulated opponents follow a human's vote after a realistic pause.
    if (!voter.isBot) this.scheduleSimVotes(targetMeta);
  }

  private scheduleSimVotes(targetMeta: PlayerMeta): void {
    const c = targetMeta.comp!;
    const targetId = targetMeta.playerId;
    for (const pid of this.activeNonAfkPlayerIds(targetId)) {
      const sim = this.players.get(pid);
      if (!sim?.isSimulatedOpponent || c.kickVotes.has(pid)) continue;
      const span = Math.max(0, this.timings.simVoteMaxMs - this.timings.simVoteMinMs);
      const delay = this.timings.simVoteMinMs + Math.floor(this.botRng() * (span + 1));
      const t = setTimeout(() => {
        void this.enqueue(() => {
          const tm = this.players.get(targetId);
          const voter = this.players.get(pid);
          if (!tm?.comp?.isAfk || tm.comp.pendingKick || !voter || voter.comp?.isAfk || !this.seatOf(voter)) return;
          if (tm.comp.kickVotes.has(pid)) return;
          this.addKickVote(tm, pid);
          this.broadcastState();
        });
      }, delay);
      c.voteTimers.push(t);
    }
  }

  private addKickVote(targetMeta: PlayerMeta, voterId: string): void {
    const c = targetMeta.comp!;
    c.kickVotes.add(voterId);
    if (c.graceDeadlineAt !== null) return;
    const eligible = new Set(this.activeNonAfkPlayerIds(targetMeta.playerId));
    const votes = [...c.kickVotes].filter((v) => eligible.has(v)).length;
    if (!hasKickMajority(votes, eligible.size)) return;
    // Majority: 8 s "Noch da?" grace period for the AFK player.
    c.graceDeadlineAt = this.now() + this.timings.afkGraceMs;
    const targetId = targetMeta.playerId;
    c.graceTimer = setTimeout(() => {
      void this.enqueue(async () => {
        await this.onAfkGraceOver(targetId);
        this.broadcastState();
      });
    }, this.timings.afkGraceMs);
  }

  private async onAfkGraceOver(playerId: string): Promise<void> {
    const meta = this.players.get(playerId);
    const c = meta?.comp;
    if (!meta || !c || !c.isAfk || c.graceDeadlineAt === null) return;
    c.graceTimer = null;
    c.graceDeadlineAt = null;
    c.pendingKick = true;
    const seat = this.seatOf(meta);
    if (!seat) return;
    // Still holding live cards in a running hand: removed once out of the pot (fast fold) or when the hand ends.
    if (this.hand && this.hand.phase !== 'complete' && this.isLive(seat)) return;
    await this.executeAfkKick(meta);
  }

  private async executeAfkKick(meta: PlayerMeta): Promise<void> {
    if (!this.seatOf(meta)) return;
    if (meta.isBot) {
      this.retireSim(meta);
      this.syncBotSeats();
      return;
    }
    for (const cid of meta.connIds) this.sendError(cid, 'AFK_KICKED', 'Du wurdest wegen Abwesenheit vom Tisch entfernt.');
    const remaining = this.settleCompetitiveExit(meta, 'afk_kick');
    this.syncBotSeats();
    await this.cashOut(meta.playerId, remaining);
  }

  private async onReconnectGraceOver(playerId: string): Promise<void> {
    const meta = this.players.get(playerId);
    if (!meta?.comp) return;
    meta.comp.disconnectTimer = null;
    if (meta.connIds.size > 0 || !this.seatOf(meta)) return;
    await this.leaveCompetitive(meta, 'disconnect');
    this.broadcastState();
  }

  /** Leave (button, 90 s disconnect): settled now, or after the hand when the player is all-in / in a runout. */
  private async leaveCompetitive(meta: PlayerMeta, reason: CompetitiveSessionSettlement['reason']): Promise<void> {
    const seat = this.seatOf(meta);
    if (!seat || !meta.comp) return;
    if (this.hand?.pending || this.mustStayInHand(seat)) {
      meta.leavePending = true;
      meta.sitOutRequested = true;
      meta.autoFoldPending = false;
      meta.comp.exitReason = reason;
      return;
    }
    const remaining = this.settleCompetitiveExit(meta, reason);
    this.syncBotSeats();
    this.broadcastState();
    await this.cashOut(meta.playerId, remaining);
  }

  /**
   * Vacates a competitive seat and settles the session: payout, session RP and — before the orbit commitment is met —
   * the early-leave penalty (escrow forfeits, strike escalation). The settlement goes to the player's sockets and
   * stays in the departed memory for a socket that comes back later. Returns the chips to cash out.
   */
  private settleCompetitiveExit(meta: PlayerMeta, reason: CompetitiveSessionSettlement['reason']): number {
    const c = meta.comp!;
    const tier = this.competitiveTier()!;
    const connIds = [...meta.connIds];
    const activePlayersCount = this.activeNonAfkPlayerIds(null).length;
    const remaining = this.vacateSeat(meta);
    const netChips = remaining - c.buyInTotal;
    const escrowRp = calculateSessionRpDelta(netChips, tier.bigBlind, tier);
    const commitmentFulfilled = c.activeHands >= tier.requiredActiveHands;
    const isBroke = remaining <= 0;
    const result = evaluateEarlyLeavePenalty({
      tier,
      commitmentFulfilled,
      isBroke,
      activePlayersCount,
      strikesInLast24h: c.strikesInLast24h,
      escrowRp,
      currentRp: c.currentRp,
    });
    const settlement: CompetitiveSessionSettlement = {
      id: randomHex(8),
      roomCode: this.roomCode,
      tierId: tier.id,
      reason: isBroke && reason === 'leave' ? 'broke' : reason,
      buyInTotal: c.buyInTotal,
      payoutChips: remaining,
      netChips,
      activeHandsPlayed: c.activeHands,
      requiredActiveHands: tier.requiredActiveHands,
      commitmentFulfilled,
      escrowRp,
      escrowForfeited: result.escrowForfeited,
      rpDeduction: result.rpDeduction,
      rpDelta: result.rpDelta,
      penaltyApplied: result.penaltyApplied,
      severity: result.severity,
      strikeCount: result.nextStrikeCount,
      newLockDurationMs: result.lockDurationMs,
    };
    for (const cid of connIds) this.send(cid, { type: 'competitive:sessionSettled', settlement });
    const gone = this.departed.get(meta.playerId);
    if (gone) gone.settlement = settlement;
    this.ensureHost();
    return remaining;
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
    if (this.isPublic() && this.hand && !this.isParticipant(seat)) return 'sitting_out';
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
      rows.push({ order: this.ledgerOrder.get(playerId) ?? Number.MAX_SAFE_INTEGER, entry });
    };
    for (const meta of this.players.values()) {
      const seat = this.seatOf(meta);
      if (!seat) continue;
      seat.isConnected = meta.isBot || meta.connIds.size > 0;
      const currentStack = seat.stack + meta.pendingStackGrant + (handLive ? seat.totalCommitted : 0);
      push(meta.playerId, meta.name, meta.totalBuyIn, meta.rebuyCount, currentStack, meta.isBot);
      if (meta.comp) seat.competitive = this.publicCompState(meta, currentStack);
    }
    for (const d of this.departed.values()) push(d.playerId, d.name, d.totalBuyIn, d.rebuyCount, d.cashedOut, d.isBot);
    rows.sort((x, y) => x.order - y.order);
    this.state.ledger = rows.map((r) => r.entry);
    if (this.isCompetitive()) {
      for (const entry of this.state.ledger) if (entry.isBot) entry.isSimulatedOpponent = true;
    }
  }

  private clearTurnTimer(): void {
    if (this.turnTimer) clearTimeout(this.turnTimer);
    this.turnTimer = null;
    this.clearBotTimer();
  }

  private clearBotTimer(): void {
    if (this.botActionTimeout) clearTimeout(this.botActionTimeout);
    this.botActionTimeout = null;
  }

  /** Runs `fn` (inside the task queue) after `ms`; starts frozen if the table is paused. */
  private schedulePhase(ms: number, fn: () => void | Promise<void>): void {
    this.clearPhaseTimer();
    const gen = ++this.phaseGen;
    this.phaseTask = { fn, dueAt: this.now() + ms, gen };
    if (this.state.isPaused) {
      this.phaseRemainingMs = ms;
      return;
    }
    this.armPhaseTimer(ms, gen);
  }

  private armPhaseTimer(ms: number, gen: number): void {
    this.phaseTimer = setTimeout(() => {
      void this.enqueue(async () => {
        const task = this.phaseTask;
        if (!task || task.gen !== gen) return; // cleared or replaced meanwhile
        if (this.phaseRemainingMs !== null) return; // paused after the timer fired: resume re-arms it
        this.phaseTimer = null;
        this.phaseTask = null;
        await task.fn();
      });
    }, ms);
  }

  /** Pause: stop the runout / show-window clock but remember how much time was left. */
  private freezePhaseTimer(): void {
    if (!this.phaseTask || this.phaseRemainingMs !== null) return;
    if (this.phaseTimer) clearTimeout(this.phaseTimer);
    this.phaseTimer = null;
    this.phaseRemainingMs = Math.max(0, this.phaseTask.dueAt - this.now());
  }

  private resumePhaseTimer(): void {
    if (!this.phaseTask || this.phaseRemainingMs === null) return;
    const ms = this.phaseRemainingMs;
    this.phaseRemainingMs = null;
    this.phaseTask.dueAt = this.now() + ms;
    this.armPhaseTimer(ms, this.phaseTask.gen);
  }

  private clearPhaseTimer(): void {
    if (this.phaseTimer) clearTimeout(this.phaseTimer);
    this.phaseTimer = null;
    this.phaseTask = null;
    this.phaseRemainingMs = null;
  }

  private clearAutoStartTimer(): void {
    if (this.autoStartTimer) clearTimeout(this.autoStartTimer);
    this.autoStartTimer = null;
  }
}

/** Puts a (re-checked) loadout on a human seat: missing slots fall back to the default look. */
function applyLoadout(seat: ServerSeatState, raw: CosmeticLoadout): void {
  const l = sanitizeLoadout(raw);
  for (const key of ['frame', 'deck', 'throw', 'badge', 'title', 'chips', 'win'] as const) {
    if (l[key]) (seat as unknown as Record<string, unknown>)[key] = l[key];
    else delete seat[key];
  }
}
