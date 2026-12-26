import type { LostCall } from '../replay/lostCall';
import type { GameMode, HandActionRecord, StakeTierId } from './economy';
import type { LevelMinutes, TournamentState } from '../tournament/rules';
import type { RpRates, TierId } from '../competitive/tiers';
import type { BadgeId, ChipSkinId, CosmeticLoadout, DeckId, FrameId, RimId, TableSkinId, ThrowId, TitleId, WinEffectId } from '../cosmetics/loadout';

export type Suit = 'S' | 'H' | 'D' | 'C';
export type Rank = 'A' | 'K' | 'Q' | 'J' | 'T' | '9' | '8' | '7' | '6' | '5' | '4' | '3' | '2';
export type CardCode = `${Rank}${Suit}`;

export type Street = 'waiting' | 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';
export type PlayerActionType = 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin';

export interface RoomConfig {
  roomCode: string;
  /** 'casual' for every invite-link room; 'competitive' for the ranked test tables (COMP-<TIER>-<CODE>). */
  mode: GameMode;
  /** Stake of the planned coin tables (docs/ECONOMY_ROADMAP.md). No room sets it yet. */
  tierId?: StakeTierId;
  maxSeats: number;         // 2..9
  smallBlind: number;
  bigBlind: number;
  startingStack: number;
  turnTimerSec: number;     // e.g. 25
  allowRabbitHunt: boolean;
  passwordHash?: string;
  /**
   * "Leere Plätze mit Bots füllen": every free seat is taken by a server-side bot that makes room for real
   * players. Off by default; set when the table is created and switchable live by the host.
   */
  fillEmptySeatsWithBots: boolean;
  /**
   * Table created by a player: 'public' is listed for everyone and gives invited guests priority on a full table,
   * absent / 'private' is reached through the link only. Fixed when the table is created.
   */
  visibility?: 'private' | 'public';
  /**
   * Three-card rule of a public table: before every hand the dealer chooses two or three hole cards. Absent: always two.
   */
  threeCardRule?: boolean;
  /** A private table played as a tournament (shared/tournament/rules.ts). Fixed when the table is created. */
  tournament?: { levelMin: LevelMinutes };
  /** "Schneller" at a private table: shorter pauses between the hands. Set by its creator, switched live by the host. */
  fastPace?: boolean;
  /** Private tables: after an all-in everybody in the hand may agree to lay the missing board cards down twice. */
  runTwice?: boolean;
  /**
   * Table skin of a table made by a player, private or public: what its creator chose, checked by the server and fixed when the table is made.
   * Everybody sees this one. Absent: the house table, as in every built-in public round and every Competitive table.
   */
  tableSkinId?: TableSkinId;
  /**
   * The stake tier of a `mode: 'competitive'` room. Casual rooms never set it. Not the same as `tierId`.
   */
  competitiveTierId?: TierId;
}

/**
 * Per-seat competitive bookkeeping, broadcast inside `PublicSeatState.competitive` (competitive rooms only).
 * Contains no cards and nothing private: every player may see who is AFK and who still owes hands.
 */
export interface CompetitiveSeatState {
  /** Chips this player bought in for in this session. */
  sessionBuyInTotal: number;
  /** Highest net result after a hand of this session, in chips (0 = never ahead). */
  sessionBestNetChips: number;
  /** Hands the player actively played (own decisions; timeout hands never count). */
  activeHandsPlayed: number;
  requiredActiveHands: number;
  commitmentFulfilled: boolean;
  /** What a big blind counts for this player, fixed when they sat down (`rpRates`). */
  rpRates: RpRates;
  /** Live session RP (calculateSessionRpDelta of the current and the best net result). */
  escrowRp: number;
  consecutiveTimeoutHands: number;
  isAfk: boolean;
  /** AFK seats may be voted off the table (active players are never kickable). */
  canVoteKick: boolean;
  /** playerIds that voted to kick this AFK seat. */
  kickVotes: string[];
  /** Votes needed for the strict majority of the active, non-AFK players. */
  kickVotesNeeded: number;
  /** Server epoch ms: the AFK player must confirm presence before this, otherwise they are removed. */
  afkGraceDeadlineAt: number | null;
  /** Grace period ran out: removed as soon as the seat is out of the pot. */
  pendingAfkKick: boolean;
}

/** Room-level competitive info (competitive rooms only). */
interface CompetitiveRoomState {
  tierId: TierId;
  shotClockSec: number;
  rabbitHuntEnabled: false;
}

/** Final settlement of one competitive session (sent to the leaving player only). */
export interface CompetitiveSessionSettlement {
  /** The table repeats a settlement on every reconnect; the id lets the profile book it once. */
  id?: string;
  roomCode: string;
  tierId: TierId;
  reason: 'leave' | 'afk_kick' | 'disconnect' | 'broke';
  buyInTotal: number;
  /** Chips paid back to the bankroll. */
  payoutChips: number;
  netChips: number;
  activeHandsPlayed: number;
  requiredActiveHands: number;
  commitmentFulfilled: boolean;
  /** Session RP before any penalty. */
  escrowRp: number;
  escrowForfeited: number;
  rpDeduction: number;
  /** Total RP change for the profile. */
  rpDelta: number;
  penaltyApplied: boolean;
  severity: 'none' | 'warning_first' | 'lock_5m' | 'ranking_warning';
  strikeCount: number;
  newLockDurationMs: number;
  /** RP of the account before and after the session, and the part challenges brought in. Missing at a server without accounts. */
  account?: { rpBefore: number; rpAfter: number; challengeRp: number };
}

export interface LedgerEntry {
  playerId: string;
  name: string;
  totalBuyIn: number;
  rebuyCount: number;
  currentStack: number;
  netProfit: number;
  /** Server-controlled ledger row. */
  isBot?: boolean;
  /** Row of a simulated competitive opponent. */
  isSimulatedOpponent?: boolean;
}

/**
 * One player's LEGALLY revealed hole cards in the last hand (ledger "Letzte Hand"). Only cards that were tabled at
 * the showdown or shown voluntarily (Show One / Show Both) ever appear here; folded or mucked cards never do.
 */
export interface LastHandRevealedHand {
  seatIndex: number;
  playerId: string;
  playerName: string;
  /** Always 2 entries: the card when shown, null when it stayed face down (e.g. Show One). */
  cards: Array<CardCode | null>;
  isWinner: boolean;
  /** Evaluated hand name (e.g. "Two Pair"), only for hands that were scored at the showdown. */
  handRankLabel?: string;
}

export interface HandLogEntry {
  handId: string;
  timestamp: number;
  summary: string;
  sawFlop: boolean;
  rakeCollected: number;
  /** Unmatched showdown chips, included in gross commitments but excluded from winners. */
  uncalledReturn?: { playerId: string; amount: number };
  /** Signed result before any deferred grants, independent of animation phase. */
  winnerNet?: Record<string, number>;
  winners: Array<{ playerId: string; name: string; amount: number; handName?: string }>;
  board: CardCode[];
  /** The board came twice: `board` is the second one, this is the first, and who won which half (player ids). */
  twice?: { board: CardCode[]; first: string[]; second: string[] };
  /**
   * Hole cards of the winners that were LEGALLY revealed, keyed by winner playerId (split pot: one entry per
   * winner). Showdown: both cards. Win without showdown: absent until the winner shows in the post-hand window
   * (Show One -> e.g. [card, null], Show Both -> both cards). Never contains unshown cards.
   */
  revealedHoleCards?: Record<string, Array<CardCode | null>>;
  /**
   * Every legally revealed hand of this hand, winners first, then the others in seat order: all showdown hands plus
   * voluntary Show One / Show Both (also from folded players in the post-hand window). Absent when nothing was shown.
   */
  revealedHands?: LastHandRevealedHand[];
  /** Structured action trace stored for the last-hand view in the settlement */
  actions: HandActionRecord[];
}

export interface PublicSeatState {
  /** The own seat only: the time reserve of this visit is spent. */
  reserveUsed?: boolean;
  /** Tournament: out, or its winner. */
  place?: number;
  /** Optional cosmetic stool frame (bots and players). No inventory, strategy or account status. */
  frame?: FrameId;
  /** Rim of the stool, earned in a league (absent = hinoki). */
  rim?: RimId;
  /** Optional cosmetic card back: this seat's face-down cards use it for everyone at the table. */
  deck?: DeckId;
  /** Motif of this seat's earned throw (absent = tomato). */
  throw?: ThrowId;
  /** Small badge on the stool rim. */
  badge?: BadgeId;
  /** Title in the small line above the name (the host label wins). */
  title?: TitleId;
  /** Chip set: glaze / inlay over this seat's stack and bet chips (value colours stay). */
  chips?: ChipSkinId;
  /** Win moment: short effect at this stool after a won showdown or a big pot. */
  win?: WinEffectId;
  seatIndex: number;
  playerId: string;
  name: string;
  stack: number;
  currentBet: number;
  totalCommitted: number;
  status: 'active' | 'folded' | 'allin' | 'sitting_out' | 'away';
  isHost: boolean;
  isConnected: boolean;
  hasCards: boolean;
  /** ONLY populated for viewer's own seat, at showdown, or when explicitly shown */
  holeCards: CardCode[] | null;
  /** Three-card hand: this seat has not laid its third card down yet. */
  threeCards?: true;
  shownCardIndices?: number[]; // e.g. [0] for Show One, [0, 1] for Show Both
  /**
   * Bumped (per hand) every time this seat tables new cards: Show One / Show Both after a fold-win, the all-in
   * runout and the showdown. Every client at the table receives it, so all of them throw exactly the newly shown
   * card(s) onto the felt at the same moment. Reset when the next hand is dealt.
   */
  revealSeq?: number;
  lastActionLabel?: string;
  /** Server seat, eligible for takeover in private games. */
  isBot?: boolean;
  /**
   * A real player asked for this bot's seat while a hand was running: the bot leaves right after the hand and
   * the reserving player sits down. Opaque reservation id (becomes the new player's id for first-time players).
   */
  reservedForPlayerId?: string | null;
  /** Competitive test phase: a server-simulated opponent (bot brain). */
  isSimulatedOpponent?: boolean;
  /** Competitive rooms only: orbit commitment, escrow and AFK state of this seat. */
  competitive?: CompetitiveSeatState;
}

export interface PublicTableState {
  roomCode: string;
  config: RoomConfig;
  isPaused: boolean;
  settlementError?: 'outbox_full' | 'storage_error';
  handId: string;
  actionSeq: number;
  street: Street;
  board: CardCode[];
  potTotal: number;
  sidePots: Array<{ amount: number; eligiblePlayerIds: string[] }>;
  dealerSeatIndex: number;
  sbSeatIndex: number;
  bbSeatIndex: number;
  activeSeatIndex: number | null;
  turnDeadlineTs: number | null;
  /** Length of the running turn after somebody spent the time reserve on it. Absent: `config.turnTimerSec`. */
  turnTotalSec?: number;
  currentHighBet: number;
  minRaiseTo: number;
  /**
   * False when the seat on the clock may only call or fold: a too small all-in does not reopen the betting for a
   * player who already acted, or everybody else is all-in. Absent (older snapshots) reads as true.
   */
  raiseAllowed?: boolean;
  seats: Array<PublicSeatState | null>;
  ledger: LedgerEntry[];
  lastHandLog: HandLogEntry | null;
  pendingRebuys: Array<{ playerId: string; name: string; amount: number }>;
  /**
   * Rabbit hunt ("Letzte Karten aufdecken"): the community cards that WOULD have come after a hand that ended
   * early (fold win, board < 5). Drawn once from the hand's real remaining deck in deal order (burn + card) when
   * the dealer asks for it. Kept apart from `board` and `lastHandLog.board`, so pot, winners and ledger never
   * change. Reset to [] whenever a hand is dealt or the table is cleared. The three rabbit-hunt fields are always
   * set by the server; optional only so older state snapshots (and fixtures) stay valid.
   */
  rabbitHuntCards?: CardCode[];
  /**
   * True only in the post-hand window of a hand that ended with board < 5 and was not rabbit-hunted yet.
   * The button shows only for the player on `dealerSeatIndex`; the server checks that again.
   */
  canDealerRevealRemainingBoard?: boolean;
  /** Server epoch ms when the post-hand window ends and the table moves on to the next hand; null otherwise. */
  nextHandAt?: number | null;
  /**
   * The hand whose post-hand show window is open right now (Show One / Show Both allowed), null otherwise.
   * Set when a hand completes, cleared before the next hand is dealt and when the table moves on. The only
   * source for the reveal menu: `lastHandLog` stays for the ledger and never grants a show by itself.
   */
  showWindowHandId?: string | null;
  /**
   * The unmatched top of the biggest contribution, handed back to its owner the moment betting closed for the
   * hand (all-in not fully called). Already in that seat's stack and no longer in `potTotal` / `sidePots`; the
   * client flies it from the pot back once. Never a win. Cleared when the next hand is dealt.
   */
  uncalledReturn?: { handId: string; playerId: string; seatIndex: number; amount: number } | null;
  /**
   * Three-card rule: the dealer is choosing two or three cards right now (`street` is 'waiting'). Without an answer
   * until `deadlineTs` (server epoch ms, null while paused) it is two.
   */
  dealChoice?: { seatIndex: number; playerId: string; deadlineTs: number | null } | null;
  /** Three-card hand before the betting: everybody lays one card down until `deadlineTs`, else the weakest one goes. */
  discard?: { deadlineTs: number | null } | null;
  /** All-in at a table with `config.runTwice`: who has not said yet whether the board comes twice. No answer until then is a no. */
  twiceOffer?: { deadlineTs: number | null; waiting: string[] } | null;
  /** The board comes twice. `winners`: who took the first half, null until that is known. */
  twice?: { run: 1 | 2; winners: Array<{ playerId: string; name: string; hand: string }> | null } | null;
  /** Private tables, from the first finished hand on. */
  evening?: Evening;
  /** Tables with `config.tournament`, from the first deal on. */
  tournament?: TournamentState;
  /** Competitive rooms only (absent in casual rooms). */
  competitive?: CompetitiveRoomState;
}

/** A private round, as everybody at the table saw it. */
export interface Evening {
  hands: number;
  /** Epoch ms: first deal and end of the last hand. */
  startedAt: number;
  endedAt: number;
  /** The hand to remember. `cards`: the winning five, empty when nobody saw them. */
  best: { name: string; chips: number; hand?: string; cards: CardCode[] } | null;
  /** The largest pot somebody took with nothing and then laid open. */
  bluff: { name: string; chips: number; cards: CardCode[] } | null;
  /** The next table with the same people, opened by `name`. */
  next?: { code: string; name: string };
}

/** Client -> Server Messages (with idempotency tokens for actions) */
export type ClientMessage =
  | {
      type: 'seat:join';
      seatIndex: number;
      name: string;
      playerId?: string;
      seatToken?: string;
      password?: string;
      /** Competitive rooms: chosen buy-in plus the profile values the settlement needs (test phase, no account). */
      competitive?: CompetitiveJoinInfo;
      /** Public tables: the matchmaker's seat hold. The held chair is used; nobody else may take it meanwhile. */
      matchReservationId?: string;
      /** Private tables: whoever comes with a party takes the next free chair when this one is gone. */
      anySeat?: boolean;
      /** What the player wears (frame, card back). The server keeps only items that can be worn right now. */
      loadout?: CosmeticLoadout;
    }
  /** Change frame / card back while seated. Same server check as on join. */
  | { type: 'cosmetics:equip'; loadout: CosmeticLoadout }
  | { type: 'seat:leave' }
  | { type: 'seat:sitOut'; sittingOut: boolean }
  | { type: 'game:action'; handId: string; actionSeq: number; action: PlayerActionType; amount?: number }
  | { type: 'game:showCards'; handId: string; mode: 'none' | 'one' | 'both'; cardIndex?: 0 | 1 }
  /** Three-card rule, dealer only, while `dealChoice` is open. */
  | { type: 'table:chooseDeal'; cards: 2 | 3 }
  /** The last hands of this table the player was part of. */
  | { type: 'hand:list' }
  /** Make a link to one of them. `own`: with the own cards, also when nobody has seen them. */
  | { type: 'hand:share'; handId: string; own: boolean }
  /** Private table: the next one is open, everybody from this evening is asked over. */
  | { type: 'evening:next'; code: string }
  /** Three-card hand: lay this one down. */
  | { type: 'game:discard'; handId: string; cardIndex: 0 | 1 | 2 }
  | { type: 'game:requestRebuy'; amount: number }
  | { type: 'emoji:send'; emojiId: string }
  /** Spend the one tomato earned this hand (bad beat / painful fold) on another occupied seat. */
  | { type: 'table:throwTomato'; targetSeatIndex: number }
  /** Dealer only, once per hand, after an early end: reveal the board cards that would have come. */
  | { type: 'table:revealRemainingBoard' }
  | { type: 'admin:pause'; paused: boolean }
  | { type: 'admin:approveRebuy'; playerId: string; approved: boolean }
  | { type: 'admin:setPace'; fast: boolean }
  /** On turn: spend the one time reserve of this visit. */
  | { type: 'game:moreTime'; handId: string }
  /** All-in, while `twiceOffer` waits for this player. */
  | { type: 'table:runTwice'; handId: string; twice: boolean }
  | { type: 'admin:updateBlinds'; smallBlind: number; bigBlind: number }
  | { type: 'admin:forceSitOut'; playerId: string }
  | { type: 'admin:kick'; playerId: string }
  | { type: 'admin:startHand' }
  /** Host: switch "Leere Plätze mit Bots füllen" on or off (live). */
  | { type: 'host:setFillBots'; enabled: boolean }
  /** Competitive: vote to kick an AFK seat (one vote per active player). */
  | { type: 'table:voteKickAfk'; targetSeatIndex: number }
  /** Competitive: "Ich bin da" — clears the own AFK state and any running kick vote. */
  | { type: 'table:confirmPresence' };

/** `strikesInLast24h` and `currentRp` count at a server without accounts only; otherwise the account knows them. */
export interface CompetitiveJoinInfo {
  buyIn: number;
  strikesInLast24h: number;
  currentRp: number;
}

/** One challenge that moved: how far it is now and, when this filled it, the RP it brought. */
export interface ChallengeStep {
  name: string;
  count: number;
  goal: number;
  /** 0 while it is still running. */
  rp: number;
}

/** A finished hand in the list of the player it is sent to. */
export interface KeptHand {
  handId: string;
  /** Epoch ms. */
  at: number;
  /** Chips this player won or lost. */
  net: number;
  /** What happened, as far as everybody at the table knows. */
  sentence: string;
  /** Only while nobody has seen the player's own cards: the sentence of a replay that shows them. */
  withOwnCards?: string;
  /** One worth sharing. */
  moment: boolean;
  /** Lost at the showdown after a call: what it takes to say whether that was right. */
  lostCall?: LostCall;
}

/** Server -> Client Messages */
export type ServerMessage =
  | { type: 'session:auth'; playerId: string; seatToken: string }
  /** `now`: the server's clock when it sent this (epoch ms). Every deadline in the state is measured against it. */
  | { type: 'state:sync'; state: PublicTableState; now?: number }
  | { type: 'emoji:broadcast'; seatIndex: number; playerId: string; emojiId: string; ts: number }
  /**
   * Sent ONLY to the player who earned (or lost) a tomato. `handId` = the qualifying hand, `expiresAt` = server
   * epoch ms, `remainingMs` = time left when sent (client clocks drift); `null` = no tomato (thrown, expired or
   * ended with the next hand). Never carries cards or reasons.
   */
  | { type: 'table:tomatoCharge'; charge: { handId: string; expiresAt: number; remainingMs: number } | null }
  /** Sent ONLY to the player whose account it counts for, after a hand that brought a challenge forward. */
  | { type: 'challenge:steps'; handId: string; steps: ChallengeStep[] }
  /** Sent ONLY to the player: the hand that just ended is one worth sharing. Again when shown cards change it. */
  | { type: 'hand:moment'; hand: KeptHand }
  /** Sent ONLY to the player who asked: newest first. */
  | { type: 'hand:list'; hands: KeptHand[] }
  /** Sent ONLY to the player who asked. `key` lets a guest delete the hand again. */
  | { type: 'hand:shared'; handId: string; own: boolean; id: string; key: string | null }
  /** Broadcast to every authorized connection in the room: play the throw from seat to seat. */
  | { type: 'table:tomatoThrown'; id: string; fromSeatIndex: number; targetSeatIndex: number; thrownAt: number; motif?: ThrowId }
  /** Competitive: the session of THIS player was settled (leave, AFK kick or 90s disconnect). */
  | { type: 'competitive:sessionSettled'; settlement: CompetitiveSessionSettlement }
  | { type: 'error'; code: string; message: string };
