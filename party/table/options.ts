import type { Rivalry } from '../../shared/social/rivalry';
import type { SessionResult, Tally } from '../../shared/challenges/seasonProgress';
import type { EconomyAdapter } from '../../shared/types/economy';
import type { CardCode, ChallengeStep, RoomConfig, ServerMessage } from '../../shared/types/protocol';
import { TOMATO_WINDOW_MS } from '../../shared/utils/tomatoTrigger';
import type { RoomReport } from '../matchmaking/matchmaker';
import type { RoomStorageLike } from '../persistence/outbox';
import type { SetupStore } from '../roomConfig';
import type { HandShelf } from './keptHands';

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
  /** Three-card rule: time the dealer has to choose two or three cards. */
  dealChoiceMs: number;
  /** Three-card hand: time to lay one card down. */
  discardMs: number;
  /** All-in: how long everybody has to agree to a second board. */
  runTwiceMs: number;
  /** Two boards: how long the winner of the first one is read. */
  firstRunHoldMs: number;
  /** Fixed bot think time (tests). null = human-like 600–1650 ms from computeBotThinkDelayMs. */
  botThinkMs: number | null;
  /** Override seat arrivals for deterministic tests. null uses the table pacing rules. */
  botArrivalMs: number | null;
  /** Competitive: an AFK seat is checked / folded this fast instead of waiting for the shot clock. */
  afkFastFoldMs: number;
  /** Tournament: how long the table waits for somebody who is away or sits out. */
  tournamentAbsentMs: number;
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
  dealChoiceMs: 3000,
  discardMs: 10_000,
  runTwiceMs: 8000,
  firstRunHoldMs: 3000,
  botThinkMs: null,
  botArrivalMs: null,
  afkFastFoldMs: 250,
  tournamentAbsentMs: 1500,
  afkGraceMs: 8000,
  reconnectGraceMs: 90_000,
  simVoteMinMs: 1200,
  simVoteMaxMs: 2200,
};

/** Intro round: the result stays long enough to be read by somebody who sees it for the first time. */
export const INTRO_TIMINGS: Partial<TableTimings> = { showWindowMs: 7000, showdownHoldMs: 10_000 };

/** "Schneller": the result is still read, but nobody waits after it. */
export const FAST_TIMINGS: Partial<TableTimings> = { showWindowMs: 2200, showdownHoldMs: 3500, autoStartDelayMs: 1500 };

/**
 * Regular bot names (luis, 2026-12-18): a recurring "player" sits at one table at a time. The worker connects the
 * room to the MatchDirectory, which leases each regular to one room. Without a client every bot gets a generated name.
 */
export interface RegularNameClient {
  lease(count: number, exclude: string[]): Promise<string[]>;
  renew(names: string[]): Promise<string[]>;
  release(names: string[]): void;
}

/** The account behind a socket, as the season book knew it when the socket opened. */
export interface AccountStanding {
  rp: number;
  /** Early leaves of Competitive tables in the last 24 hours. */
  leaves: number[];
  /** Items this account has earned for ever. */
  keepsakes: string[];
}

export interface TableAccount extends AccountStanding {
  id: string;
}

/** Hands with one other player. `account`: their account, otherwise `simulated` is the name of a simulated one. */
export type Meeting = { rivalry: Rivalry } & ({ account: string } | { simulated: string });

/**
 * RP and challenges of the accounts (worker/seasonBook.ts). A table without it knows no accounts: nothing is counted,
 * and a Competitive seat needs none. A booking id counts once, however often it is sent.
 */
export interface SeasonBook {
  standing(accountId: string, now: number): Promise<AccountStanding>;
  /** Adds hands. Null: the account is gone. */
  count(accountId: string, bookingId: string, tally: Tally, at: number): Promise<{ rp: number; steps: ChallengeStep[] } | null>;
  /** Adds hands to how it stands between this account and its friends. Whoever is no friend of it is passed over. */
  meet(accountId: string, bookingId: string, met: readonly Meeting[], at: number): Promise<void>;
  /** Adds a finished Competitive session. */
  settle(accountId: string, bookingId: string, result: SessionResult, at: number): Promise<void>;
}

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
  /** Buy-ins and finished hands go through here. Default: createCasualEconomyAdapter(). */
  economy?: EconomyAdapter;
  timings?: Partial<TableTimings>;
  /** Injectable for deterministic tests. Defaults to the crypto Fisher-Yates shuffle. */
  deckFactory?: () => CardCode[];
  now?: () => number;
  logger?: Pick<Console, 'error'>;
  /** Injectable randomness for bots (style, names, decisions, think time). Defaults to Math.random. */
  botRng?: () => number;
  /**
   * Public tables: the matchmaker decides seats, fills and releases (party/matchmaking). The room only
   * executes and reports back; without a listener the table keeps its own seat lifecycle.
   */
  match?: MatchListener;
  storage?: RoomStorageLike;
  /** Keeps the rules of a table made by a player across a server restart. Without it a restarted table starts over. */
  setupStore?: SetupStore;
  /** A hand was settled into the outbox. The Worker sets a Durable Object alarm to deliver it. */
  onSettled?: () => void;
  seasonBook?: SeasonBook;
  handShelf?: HandShelf;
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
  /** Null: no tournament. Once it has begun nobody can join. */
  tournament: 'open' | 'begun' | null;
  /** Name of whoever runs a private table. Null: nobody yet, or a table with a password. */
  host: string | null;
}
