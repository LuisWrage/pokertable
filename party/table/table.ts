import { getTier, type CompetitiveTier } from '../../shared/competitive/tiers';
import { createCasualEconomyAdapter } from '../../shared/engine/economyHooks';
import { createShuffledDeck, type PotContribution, type ServerSeatState, type ServerTableState } from '../../shared/engine/pokerEngine';
import type { EconomyAdapter } from '../../shared/types/economy';
import type { CardCode, ServerMessage } from '../../shared/types/protocol';
import { isIntroRound, isPublicCasual } from '../../shared/utils/tableCodes';
import { balancing } from '../config/balancing.config';
import { migrateRoom, type RoomStorageLike } from '../persistence/outbox';
import { bracketOfCode, buildCompetitiveRoomConfig, buildRoomConfig, parseCompetitiveRoomCode, type SetupStore } from '../roomConfig';
import { Arrivals } from './arrivals';
import { Betting } from './betting';
import { BotNames } from './botNaming';
import { BotSocial } from './botSocial';
import { BotTurns } from './botTurns';
import { Bots } from './bots';
import { Chairs } from './chairs';
import { Companions } from './companions';
import { Challenges } from './challenges';
import { Rivals } from './rivals';
import { CompetitiveSessions } from './competitive';
import { Connections } from './connections';
import { Dealing } from './dealing';
import { Emotes } from './emotes';
import { HandEnd } from './handEnd';
import { HostControls } from './hostControls';
import { Evening } from './evening';
import { KeptHands, type HandShelf } from './keptHands';
import { Matchmaking } from './matchmaking';
import { Messages } from './messages';
import { emptyTable, type ConnInfo, type HandState, type PlayerMeta } from './model';
import { DEFAULT_TIMINGS, FAST_TIMINGS, INTRO_TIMINGS, type PokerTableOptions, type SeasonBook, type TableTimings, type TableTransport } from './options';
import { PhaseClock } from './phaseClock';
import { Reveal } from './reveal';
import { Seating } from './seating';
import { Settlement } from './settlement';
import { RoomSetup } from './setup';
import { Tournament } from './tournament';
import { RunTwice } from './runTwice';
import { ThreeCards } from './threeCards';
import { TableView } from './view';

/**
 * The table itself: its state, the people at it and the parts that play the game (one file each in this folder). Every
 * part gets this object and finds the others through it. From outside only `PokerTable` (../pokerTable.ts) is used.
 */
export class Table {
  readonly roomCode: string;
  readonly economy: EconomyAdapter;
  private readonly transport: TableTransport;
  private readonly pace: Record<'normal' | 'fast', TableTimings>;
  readonly deckFactory: () => CardCode[];
  readonly now: () => number;
  /** When this room object came up (opening time of the table for the ledger). */
  readonly openedMs: number;
  /** Called after a hand was durably settled, so the host can wake the outbox transport. */
  readonly onSettled?: () => void;
  /** RP and challenges of the accounts. Missing: this server knows no accounts. */
  readonly seasonBook?: SeasonBook;
  /** Where shared hands live. Missing: no hand of this table can be shared. */
  readonly handShelf?: HandShelf;
  readonly logger: Pick<Console, 'error'>;

  state: ServerTableState;
  readonly conns = new Map<string, ConnInfo>();
  /** Seated players only. Players who leave are moved to `departed` (compact, capped). */
  readonly players = new Map<string, PlayerMeta>();
  hand: HandState | null = null;
  readonly storage?: RoomStorageLike;
  /**
   * Pool fixed by a matchmaker code (`COMP-<TIER>-M<P|R>…`) from construction on. Such a room never
   * runs the local arrival timer: only the matchmaker seats simulated opponents, and never on a ranked table.
   */
  readonly codePool: 'practice' | 'ranked' | null;
  readonly publicCasual: boolean;
  /** A public round for one new player, who has all the time in the world there. */
  readonly intro: boolean;
  handCounter = 0;
  autoDeal = false;
  readonly setupStore?: SetupStore;

  readonly botRng: () => number;
  private queue: Promise<void> = Promise.resolve();
  disposed = false;

  readonly clock = new PhaseClock(this);
  readonly names = new BotNames(this);
  readonly companions = new Companions(this);
  readonly matchmaking = new Matchmaking(this);
  readonly arrivals = new Arrivals(this);
  readonly emotes = new Emotes(this);
  readonly reveal = new Reveal(this);
  readonly botSocial = new BotSocial(this);
  readonly botTurns = new BotTurns(this);
  readonly bots = new Bots(this);
  readonly competitive = new CompetitiveSessions(this);
  readonly challenges = new Challenges(this);
  readonly rivals = new Rivals(this);
  readonly chairs = new Chairs(this);
  readonly host = new HostControls(this);
  readonly seating = new Seating(this);
  readonly connections = new Connections(this);
  readonly setup = new RoomSetup(this);
  readonly betting = new Betting(this);
  readonly settlement = new Settlement(this);
  readonly keptHands = new KeptHands(this);
  readonly evening = new Evening(this);
  readonly handEnd = new HandEnd(this);
  readonly dealing = new Dealing(this);
  readonly tournament = new Tournament(this);
  readonly threeCards = new ThreeCards(this);
  readonly runTwice = new RunTwice(this);
  readonly view = new TableView(this);
  readonly messages = new Messages(this);

  constructor(opts: PokerTableOptions) {
    this.roomCode = opts.roomCode;
    this.publicCasual = isPublicCasual(this.roomCode);
    this.intro = isIntroRound(this.roomCode);
    this.transport = opts.transport;
    this.economy = opts.economy ?? createCasualEconomyAdapter();
    const normal = { ...DEFAULT_TIMINGS, ...(this.intro ? INTRO_TIMINGS : {}) };
    this.pace = { normal: { ...normal, ...opts.timings }, fast: { ...normal, ...FAST_TIMINGS, ...opts.timings } };
    this.deckFactory = opts.deckFactory ?? createShuffledDeck;
    this.now = opts.now ?? (() => Date.now());
    this.openedMs = this.now();
    this.onSettled = opts.onSettled;
    this.seasonBook = opts.seasonBook;
    this.handShelf = opts.handShelf;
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
    } else {
      this.setupStore = opts.setupStore;
      const saved = this.setupStore?.load() ?? null;
      this.state = emptyTable(this.roomCode, saved?.config ?? buildRoomConfig(this.roomCode, null));
      if (saved) {
        this.setup.passwordHash = saved.passwordHash;
        this.setup.inviteKey = saved.inviteKey;
        this.setup.creatorKey = saved.creatorKey;
        this.setup.configured = true;
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    this.matchmaking.dispose();
    this.names.dispose();
    this.companions.dispose();
    this.arrivals.cancel();
    this.botSocial.cancelAll();
    this.betting.clearTurnTimer();
    this.clock.clear();
    this.dealing.clearAutoStartTimer();
    for (const meta of this.players.values()) this.competitive.clearTimers(meta);
  }

  /* ------------------------------------- one after another, and out ------------------------------------- */

  /** Messages, timers and answers from other services run one after another, never two at once. */
  enqueue(fn: () => void | Promise<void>): Promise<void> {
    const run = this.queue.then(fn).catch((err: unknown) => {
      this.logger.error('[table] task failed', err);
    });
    this.queue = run;
    return run;
  }

  send(connId: string, msg: ServerMessage): void {
    try {
      this.transport.send(connId, msg);
    } catch (err) {
      this.logger.error('[table] send failed', err);
    }
  }

  sendError(connId: string, code: string, message: string): void {
    this.send(connId, { type: 'error', code, message });
  }

  closeConn(connId: string, code: number, reason: string): void {
    try {
      this.transport.close?.(connId, code, reason);
    } catch (err) {
      this.logger.error('[table] close failed', err);
    }
  }

  broadcast(msg: ServerMessage): void {
    for (const [connId, info] of this.conns) if (info.authorized) this.send(connId, msg);
  }

  /** Resolves once everything queued so far has run. */
  idle(): Promise<void> {
    return this.queue;
  }

  /* ----------------------------------------- what kind of table ----------------------------------------- */

  /** Table a player created as public (CLUB code). The built-in rounds are `publicCasual`. */
  isOpenTable(): boolean {
    return this.state.config.visibility === 'public';
  }

  /** How long things stay on the table: the host may shorten it while people play. */
  get timings(): TableTimings {
    return this.state.config.fastPace ? this.pace.fast : this.pace.normal;
  }

  isPublic(): boolean {
    return this.publicCasual || this.isOpenTable();
  }

  isCompetitive(): boolean {
    return this.state.config.mode === 'competitive' && Boolean(this.state.config.competitiveTierId);
  }

  competitiveTier(): CompetitiveTier | null {
    const id = this.state.config.competitiveTierId;
    return this.state.config.mode === 'competitive' && id ? getTier(id) : null;
  }

  /* ------------------------------------------- who is at it --------------------------------------------- */

  isBotSeat(seatIndex: number): boolean {
    const seat = this.state.seats[seatIndex];
    return Boolean(seat && this.players.get(seat.playerId)?.isBot);
  }

  humanSeatedCount(): number {
    let n = 0;
    for (const m of this.players.values()) if (!m.isBot && m.seatIndex !== null) n += 1;
    return n;
  }

  /** Somebody is here to see the table play. A Competitive table plays for those who sit at it, never for people who only look on. */
  hasAudience(): boolean {
    return [...this.conns.values()].some((c) => c.authorized && (!this.isCompetitive() || c.playerId !== null));
  }

  humanPresent(): boolean {
    if (this.isPublic()) return this.hasAudience();
    return [...this.players.values()].some(p => !p.isBot && p.seatIndex !== null && p.connIds.size > 0 && !p.leavePending);
  }

  /** The one person of an intro round thinks as long as they like. Somebody else at the table, or nobody at the other end: the clock runs. */
  thinksWithoutClock(meta: PlayerMeta | undefined): boolean {
    return this.intro && Boolean(meta && !meta.isBot && meta.connIds.size > 0) && this.humanSeatedCount() === 1;
  }

  seatOf(meta: PlayerMeta): ServerSeatState | null {
    if (meta.seatIndex === null) return null;
    const seat = this.state.seats[meta.seatIndex];
    return seat && seat.playerId === meta.playerId ? seat : null;
  }

  idleStatus(seat: ServerSeatState, meta: PlayerMeta): ServerSeatState['status'] {
    if (!seat.isConnected) return 'away';
    if (this.isPublic() && this.hand && !this.isParticipant(seat)) return 'sitting_out';
    if (meta.sitOutRequested || seat.stack + meta.pendingStackGrant <= 0) return 'sitting_out';
    return 'active';
  }

  clockwiseFrom(start: number): number[] {
    const n = this.state.config.maxSeats;
    return Array.from({ length: n }, (_, k) => (start + k) % n);
  }

  /* ------------------------------------------ in the hand ----------------------------------------------- */

  /** Dealt into the current hand (any phase, folded or not). */
  isParticipant(seat: ServerSeatState): boolean {
    return Boolean(this.hand && this.hand.contrib.has(seat.playerId));
  }

  isLive(seat: ServerSeatState): boolean {
    const c = this.hand?.contrib.get(seat.playerId);
    return Boolean(c && !c.folded);
  }

  liveContribs(): PotContribution[] {
    return this.hand ? [...this.hand.contrib.values()].filter((c) => !c.folded) : [];
  }

  committedTotal(): number {
    let sum = 0;
    if (this.hand) for (const c of this.hand.contrib.values()) sum += c.committed;
    return sum;
  }
}
