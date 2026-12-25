import type { Meeting } from './options';
import { sanitizeLoadout, type CosmeticLoadout } from '../../shared/cosmetics/loadout';
import type { PayoutResult, PotContribution, ServerSeatState, ServerTableState } from '../../shared/engine/pokerEngine';
import { EMPTY_CAREER, type Career } from '../../shared/social/career';
import type { HandActionRecord } from '../../shared/types/economy';
import type {
  CardCode,
  ClientMessage,
  CompetitiveSessionSettlement,
  LastHandRevealedHand,
  RoomConfig,
  Street,
} from '../../shared/types/protocol';
import type { Profile } from '../botProfile';
import type { Skill } from '../botSkill';
import type { SettleInput } from '../persistence/outbox';
import { randomHex } from '../roomConfig';
import type { TableAccount } from './options';

export type BettingStreet = Exclude<Street, 'waiting' | 'showdown'>;
export type ActionSource = 'player' | 'timeout' | 'auto' | 'bot';

export interface ConnInfo {
  /** Seated player bound to this socket (null = spectator / not seated). */
  playerId: string | null;
  /** Player who last left from this socket — lets the same socket re-sit with its old stack. */
  lastPlayerId: string | null;
  /** Password rooms: false until the socket proved it may watch (password, seat token, creator). */
  authorized: boolean;
  wrongPasswords: number;
  /** Public table of a player: this socket brought the invite key (or created the table). */
  invited: boolean;
  /** The browser that made this table. */
  creator: boolean;
  /** Emoji cooldown keyed per connection (survives leave / rejoin under a new identity). */
  lastEmojiTs: number;
  /** Who is signed in on this browser. Null: a guest. */
  account: TableAccount | 'unreachable' | null;
}

export interface RateState {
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
export interface DepartedPlayer {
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
  companion?: boolean;
  /** Competitive: the settlement of this session, re-sent if the player's socket comes back with its token. */
  settlement?: CompetitiveSessionSettlement;
}

/** Competitive bookkeeping of one seated player (humans and simulated opponents). Server-only. */
export interface CompetitiveTrack {
  buyInTotal: number;
  /** Highest net result after a hand of this session, in chips (0 = never ahead). */
  bestNetChips: number;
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
  /** From the account; at a server without accounts from the join message. */
  strikesInLast24h: number;
  currentRp: number;
  /** Part of `currentRp` that challenges brought in during this session. */
  challengeRp: number;
  /** Why the seat is being settled once a pending leave (all-in) completes. */
  exitReason: CompetitiveSessionSettlement['reason'] | null;
  graceTimer: ReturnType<typeof setTimeout> | null;
  disconnectTimer: ReturnType<typeof setTimeout> | null;
  voteTimers: Array<ReturnType<typeof setTimeout>>;
}

/** What the challenges remember of one player between two hands. */
interface ChallengeTrack {
  /** Hands played since sitting down. */
  hands: number;
  /** Hands won in a row. */
  streak: number;
  /** Hands played that are not in the account yet. */
  open: number;
  /** What these and other hands add to the career, not in the account yet either. */
  career: Career;
}

/** The hands of this visit, for the player window. Everybody has them, with or without an account. */
interface VisitCount {
  hands: number;
  won: number;
}

/** Seated player (the `players` map only ever contains seated players). */
export interface PlayerMeta {
  skill?: Skill;
  visitId: string;
  /** When this visit began (ledger registration). */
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
  /**
   * Server-side bot: no sockets, always "connected", acts through the bot brain. Every bot stands for a person, with a
   * life of its own (party/social/persona.ts).
   */
  isBot: boolean;
  /** Bot somebody brought along as a friend (companions.ts). */
  companion?: boolean;
  /** Bot play style (server-only, never broadcast). */
  profile?: Profile;
  /** Competitive test phase: bot that stands in for a real opponent. */
  isSimulatedOpponent: boolean;
  /** Public table of a player: came through the invite link, so nobody takes this chair away. */
  invited?: boolean;
  /** Competitive rooms only. */
  comp: CompetitiveTrack | null;
  /** The account whose RP and challenges this seat plays for. Null: a guest or a bot. */
  accountId: string | null;
  challenges: ChallengeTrack;
  visit: VisitCount;
  /** Hands with the others that are not in the account yet, by person (rivals.ts). */
  met: Map<string, Meeting>;
}

/** Somebody at the table as the worker gets to know them. Server only: the browser never learns who is simulated. */
export type Seated = { name: string; here: VisitCount } & (
  | { kind: 'account'; accountId: string }
  | { kind: 'simulated'; rpFloor: number | null }
  | { kind: 'guest' });

/** A spectator asked for a bot's seat during a hand: executed right after the hand. */
export interface SeatReservation {
  connId: string;
  reservationId: string;
  msg: Extract<ClientMessage, { type: 'seat:join' }>;
}

export interface HandState {
  starts: Map<string, { startChips: number; visitId: string }>;
  /** Ledger registration: kind and visit start of each participant, captured when the hand starts. */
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
  /** Players whose clock ran out in this hand. */
  timedOut: Set<string>;
  sawFlop: boolean;
  publicBoardAtLock?: CardCode[];
  /** `discard`: a three-card hand before the betting, somebody still holds three. */
  phase: 'discard' | 'betting' | 'runout' | 'complete';
  /** Everybody agreed to lay the missing board cards down twice: the board they share, and what the first time brought. */
  twice?: { street: BettingStreet; board: CardCode[]; first: { board: CardCode[]; scores: Map<string, number>; names: Map<string, string> } | null };
  /** Dealt with three cards. */
  threeCards: boolean;
  reachedShowdown: boolean;
  /** Unmatched top of the biggest contribution, returned when betting closed for the hand. */
  uncalledReturn?: PayoutResult;
  /** Bets / raises on the current street (blinds excluded) — bot context. */
  raisesThisStreet: number;
  /** Last preflop raiser (bot c-bet logic). */
  preflopAggressor: string | null;
}

export interface ActionError {
  code: string;
  message: string;
}

const MAX_NAME_LENGTH = 18;

/** Ledger order for revealed hands: winners first, then everyone else, each group in seat order. */
export function byWinnerThenSeat(a: LastHandRevealedHand, b: LastHandRevealedHand): number {
  return Number(b.isWinner) - Number(a.isWinner) || a.seatIndex - b.seatIndex;
}

export function sanitizeName(raw: string): string {
  // Strip control chars, collapse whitespace, cap length.
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME_LENGTH);
}

export function nameKeyOf(name: string): string {
  return name.normalize('NFKC').toLowerCase();
}

export function newCounts(): Pick<PlayerMeta, 'challenges' | 'visit' | 'met'> {
  return { challenges: { hands: 0, streak: 0, open: 0, career: EMPTY_CAREER }, visit: { hands: 0, won: 0 }, met: new Map() };
}

export function newPlayerId(): string {
  return typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `p-${randomHex(16)}`;
}

/**
 * Puts a (re-checked) loadout on a human seat: missing slots fall back to the default look. Earned pieces are worn only
 * by the account that has them.
 */
export function applyLoadout(seat: ServerSeatState, raw: CosmeticLoadout, { account }: Pick<ConnInfo, 'account'>): void {
  const l = sanitizeLoadout(raw, account && account !== 'unreachable' ? account.keepsakes : []);
  for (const key of ['rim', 'frame', 'deck', 'throw', 'badge', 'title', 'chips', 'win'] as const) {
    if (l[key]) (seat as unknown as Record<string, unknown>)[key] = l[key];
    else delete seat[key];
  }
}

/** A table nobody has sat down at yet. */
export function emptyTable(roomCode: string, config: RoomConfig): ServerTableState {
  return {
    roomCode,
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
