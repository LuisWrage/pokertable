/**
 * draft-tanh-v1 rating engine (Schritt 2B, Abschnitt 3). NOT ACTIVE: nothing imports this from the live room.
 *
 * Pure and deterministic: no clock, no randomness, no I/O. Every time value comes from the inputs. The engine
 * emits row-shaped effects that mirror migrations/global/0002_rating.sql (rating_blocks, block_members,
 * rating_history, final_ranks, season_badges), so a single serializer (see party/persistence/ingest.ts) can
 * write them to D1 in one guarded batch.
 *
 * Formula (docs/PokerTable_Claude_Uebergabe_V3.md):
 *   per hand  E = 1 / (1 + 10^((oppAvg - own) / 400))
 *   block     S = (1 + tanh(netBB / (5 n))) / 2,   change = K * n / 10 * (S - mean E)
 * Ratings are stored as integer milli-points. Only the block result is rounded (to 0.001, half away from zero).
 *
 * Decisions documented here (also in docs/rating-drift-2B.md):
 * - Only the human-only `ranked` pool is rated; practice, simulation and private hands are ignored.
 * - A hand is rated once per event_id (reconnects/redelivery are duplicates). It must be server-confirmed,
 *   have at least two participants, and all of them must be humans.
 * - "Rated hands" (for the 30-hand provisional phase) count per player and pool over the lifetime, not per season.
 * - Blocks: full at 10 members; the 30th rated hand closes the block ('provisional'); exit, season end and a
 *   season change close partial blocks. K is fixed when the block opens: 32 while ratedHands < 30, then 16 below
 *   1800 and 12 at/above 1800. Because hand 30 always closes a block, no block mixes provisional and regular K.
 * - Season by hand START. A late hand whose season is older than a participant's current season, or whose
 *   season is already closed, is not rated ('stale-season' / 'season-closed'); its stats still count elsewhere.
 * - Decay and season rollover are evaluated lazily and chronologically per player (`advance`), so the result is
 *   independent of when a job happens to run: decay day d (UTC day number) applies when d >= lastActiveDay + 8
 *   and d has fully elapsed. At most 15 points per day, never below 1400, nothing for ratings <= 1400.
 *   Season rollover keeps half of the distance to 1200 and happens at the exact boundary time.
 */
import { balancing } from '../config/balancing.config';
import { netMicroBB, roundHalfAway } from './stats';

const R = balancing.rating;
const SEASON = balancing.season;

export const FORMULA = R.formula;
export const DAY_MS = 86_400_000;
export const SEASON_MS = SEASON.days * DAY_MS;
export const SEASON_ANCHOR_MS = Date.parse(SEASON.anchorUtc);
export const START_MILLI = R.start * 1000;
const FLOOR_MILLI = R.decay.floor * 1000;
const DECAY_MILLI = R.decay.daily * 1000;
const HIGH_MILLI = R.highAt * 1000;

export type Pool = 'private' | 'ranked' | 'practice' | 'simulation';
export const RATED_POOL = 'ranked' as const;

// ---------------------------------------------------------------- pure math

/** Expected score of one hand, ratings in milli-points. */
export function expectation(ownMilli: number, opponentsMilli: number): number {
  return 1 / (1 + 10 ** ((opponentsMilli - ownMilli) / 1000 / R.scale));
}

/** Block score S for the summed net BB over n hands. */
export function blockScore(netBB: number, hands: number): number {
  return (1 + Math.tanh(netBB / (R.bbPerHandScale * hands))) / 2;
}

export interface BlockMemberMath { selfMilli: number; opponentsMilli: number; netMicroBB: number }

/** Unrounded rating change in points. */
export function blockChange(k: number, members: readonly BlockMemberMath[]): number {
  const n = members.length;
  if (!n) return 0;
  const netBB = members.reduce((s, m) => s + m.netMicroBB, 0) / 1_000_000;
  const meanE = members.reduce((s, m) => s + expectation(m.selfMilli, m.opponentsMilli), 0) / n;
  return k * (n / R.blockHands) * (blockScore(netBB, n) - meanE);
}

/** Change rounded once, at block end, to 0.001 points = 1 milli. */
export function blockChangeMilli(k: number, members: readonly BlockMemberMath[]): number {
  return roundHalfAway(blockChange(k, members) * 1000);
}

export function kFactor(ratedHandsBefore: number, ratingMilli: number): number {
  if (ratedHandsBefore < R.provisionalHands) return R.k.provisional;
  return ratingMilli >= HIGH_MILLI ? R.k.high : R.k.standard;
}

/** One day of decay. Returns the new rating (unchanged at or below the floor). */
export function decayStep(ratingMilli: number): number {
  if (ratingMilli <= FLOOR_MILLI) return ratingMilli;
  return ratingMilli - Math.min(DECAY_MILLI, ratingMilli - FLOOR_MILLI);
}

/** Season soft reset: keep half of the distance to the start rating. */
export function softReset(ratingMilli: number): number {
  return START_MILLI + roundHalfAway((ratingMilli - START_MILLI) * SEASON.keepFraction);
}

// ---------------------------------------------------------------- seasons

export interface SeasonWindow { index: number; id: string; startMs: number; endMs: number }

export function seasonId(index: number): string {
  return 'S' + String(index + 1).padStart(3, '0');
}

export function seasonByIndex(index: number, anchorMs = SEASON_ANCHOR_MS): SeasonWindow {
  const startMs = anchorMs + index * SEASON_MS;
  return { index, id: seasonId(index), startMs, endMs: startMs + SEASON_MS };
}

/** Season containing `ms` (start inclusive, end exclusive). Null before the anchor: nothing is rated then. */
export function seasonAt(ms: number, anchorMs = SEASON_ANCHOR_MS): SeasonWindow | null {
  if (ms < anchorMs) return null;
  return seasonByIndex(Math.floor((ms - anchorMs) / SEASON_MS), anchorMs);
}

export const utcDay = (ms: number) => Math.floor(ms / DAY_MS);

// ---------------------------------------------------------------- ranking

export interface RankEntry { playerId: string; ratingMilli: number; hands: number }
export interface RankedPlayer extends RankEntry { rank: number; badge: string | null }

export const SEASON_BADGES: Record<number, string> = { 1: 'badge_season_01', 10: 'badge_season_10', 25: 'badge_season_25' };

/** Places that earn a percentile badge: floor(pct x field). Small fields may award nobody. */
export function badgeCutoff(pct: number, field: number): number {
  return Math.floor((pct * field) / 100);
}

/**
 * Final standings. Only players with >= minimumHands in the season are ranked. Shared ranks:
 * rank = 1 + number of players with a strictly better rating. A player receives only the highest badge whose
 * cutoff covers his rank (ties at a cutoff all receive it).
 */
export function rankSeason(entries: readonly RankEntry[], minimumHands: number = SEASON.minimumHands): RankedPlayer[] {
  const field = entries.filter(e => e.hands >= minimumHands)
    .sort((a, b) => b.ratingMilli - a.ratingMilli || (a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0));
  const pcts = [...SEASON.topPct].sort((a, b) => a - b);
  let better = 0;
  return field.map((e, i) => {
    if (i > 0 && field[i - 1]!.ratingMilli > e.ratingMilli) better = i;
    const rank = better + 1;
    const pct = pcts.find(p => rank <= badgeCutoff(p, field.length));
    return { ...e, rank, badge: pct === undefined ? null : SEASON_BADGES[pct]! };
  });
}

// ---------------------------------------------------------------- engine state and effects

export interface RatingHandPlayer { playerId: string; kind: 'human' | 'ai'; startChips: number; endChips: number }

export interface RatingHandInput {
  eventId: string;
  pool: Pool;
  startedMs: number;
  settledMs: number;
  bigBlind: number;
  /** Set only after the hand was durably settled by the room AND accepted by the global ingest. */
  serverConfirmed: boolean;
  players: RatingHandPlayer[];
}

export interface BlockRow {
  id: string; player_id: string; season_id: string; pool: 'ranked'; formula: string; initial_milli: number; k: number;
}
export interface MemberRow {
  block_id: string; player_id: string; pool: 'ranked'; event_id: string; ordinal: number;
  opponents_milli: number; self_milli: number;
}
export type CloseReason = 'full' | 'exit' | 'season' | 'provisional';
export interface HistoryRow {
  id: string; player_id: string; season_id: string; pool: 'ranked'; kind: 'block' | 'decay' | 'reset';
  block_id: string | null; day_utc: number | null; before_milli: number; after_milli: number; at_ms: number;
}
export interface FinalRankRow { season_id: string; pool: 'ranked'; player_id: string; rank_no: number; rating_milli: number }
export interface BadgeRow { season_id: string; pool: 'ranked'; player_id: string; item_id: string; awarded_ms: number }

export type RatingEffect =
  | { type: 'blockOpened'; row: BlockRow }
  | { type: 'memberAdded'; row: MemberRow }
  | { type: 'blockPosted'; blockId: string; playerId: string; reason: CloseReason; postedMs: number; history: HistoryRow }
  | { type: 'decay'; history: HistoryRow }
  | { type: 'reset'; history: HistoryRow }
  | { type: 'finalRank'; row: FinalRankRow }
  | { type: 'badge'; row: BadgeRow };

export interface OpenMember extends BlockMemberMath { eventId: string; ordinal: number }
interface OpenBlock { id: string; seasonIndex: number; initialMilli: number; k: number; members: OpenMember[] }

export interface PlayerRating {
  playerId: string;
  ratingMilli: number;
  ratedHands: number;
  seasonIndex: number;
  seasonHands: number;
  lastActiveDay: number | null;
  decayedThroughDay: number | null;
  blockCount: number;
  open: OpenBlock | null;
  /** Rating and hand count frozen at each season rollover. Keyed by season index. */
  finals: Record<number, { ratingMilli: number; hands: number }>;
}

export interface SeasonResult { seasonIndex: number; seasonId: string; standings: RankedPlayer[] }

export interface RatingSnapshot {
  anchorMs: number;
  players: PlayerRating[];
  events: string[];
  closedSeasons: SeasonResult[];
}

export type ApplyStatus =
  | { status: 'rated'; effects: RatingEffect[] }
  | { status: 'duplicate'; effects: [] }
  | { status: 'ignored'; reason: 'pool' | 'unconfirmed' | 'non-human' | 'too-few' | 'invalid' | 'no-season'
      | 'season-closed' | 'stale-season'; effects: [] };

const clone = <T>(x: T): T => structuredClone(x);

export class RatingEngine {
  private readonly players = new Map<string, PlayerRating>();
  private readonly events = new Set<string>();
  private readonly closed = new Map<number, SeasonResult>();

  constructor(readonly anchorMs = SEASON_ANCHOR_MS) {}

  static restore(snapshot: RatingSnapshot): RatingEngine {
    const engine = new RatingEngine(snapshot.anchorMs);
    for (const p of snapshot.players) engine.players.set(p.playerId, clone(p));
    for (const e of snapshot.events) engine.events.add(e);
    for (const s of snapshot.closedSeasons) engine.closed.set(s.seasonIndex, clone(s));
    return engine;
  }

  snapshot(): RatingSnapshot {
    const sorted = [...this.players.values()].sort((a, b) => (a.playerId < b.playerId ? -1 : 1));
    return {
      anchorMs: this.anchorMs, players: sorted.map(clone), events: [...this.events].sort(),
      closedSeasons: [...this.closed.values()].sort((a, b) => a.seasonIndex - b.seasonIndex).map(clone),
    };
  }

  get(playerId: string): Readonly<PlayerRating> | undefined {
    return this.players.get(playerId);
  }

  ratingOf(playerId: string): number {
    return this.players.get(playerId)?.ratingMilli ?? START_MILLI;
  }

  allPlayers(): readonly PlayerRating[] {
    return [...this.players.values()];
  }

  /** Rate one settled hand. All-or-nothing: an ignored hand changes no state. */
  applyHand(hand: RatingHandInput): ApplyStatus {
    if (hand.pool !== RATED_POOL) return { status: 'ignored', reason: 'pool', effects: [] };
    if (!hand.serverConfirmed) return { status: 'ignored', reason: 'unconfirmed', effects: [] };
    if (this.events.has(hand.eventId)) return { status: 'duplicate', effects: [] };
    if (hand.players.some(p => p.kind !== 'human')) return { status: 'ignored', reason: 'non-human', effects: [] };
    if (hand.players.length < 2) return { status: 'ignored', reason: 'too-few', effects: [] };
    const ids = new Set(hand.players.map(p => p.playerId));
    if (ids.size !== hand.players.length || !(hand.bigBlind > 0) || hand.settledMs < hand.startedMs) {
      return { status: 'ignored', reason: 'invalid', effects: [] };
    }
    const season = seasonAt(hand.startedMs, this.anchorMs);
    if (!season) return { status: 'ignored', reason: 'no-season', effects: [] };
    if (this.closed.has(season.index)) return { status: 'ignored', reason: 'season-closed', effects: [] };
    if (hand.players.some(p => (this.players.get(p.playerId)?.seasonIndex ?? -1) > season.index)) {
      return { status: 'ignored', reason: 'stale-season', effects: [] };
    }

    const effects: RatingEffect[] = [];
    const states = hand.players.map(p => this.ensure(p.playerId, season.index));
    for (const s of states) this.advance(s, hand.startedMs, effects);
    // Snapshot every rating before any block of this hand closes, so player order never matters.
    const before = new Map(states.map(s => [s.playerId, s.ratingMilli]));
    const day = utcDay(hand.startedMs);

    hand.players.forEach((p, i) => {
      const s = states[i]!;
      const others = hand.players.filter(o => o.playerId !== p.playerId);
      const opponentsMilli = roundHalfAway(others.reduce((sum, o) => sum + before.get(o.playerId)!, 0) / others.length);
      if (!s.open) {
        s.blockCount += 1;
        s.open = {
          id: `${s.playerId}:${RATED_POOL}:${s.blockCount}`, seasonIndex: season.index,
          initialMilli: s.ratingMilli, k: kFactor(s.ratedHands, s.ratingMilli), members: [],
        };
        effects.push({ type: 'blockOpened', row: {
          id: s.open.id, player_id: s.playerId, season_id: season.id, pool: RATED_POOL, formula: FORMULA,
          initial_milli: s.open.initialMilli, k: s.open.k,
        } });
      }
      const member: OpenMember = {
        eventId: hand.eventId, ordinal: s.open.members.length + 1, opponentsMilli,
        selfMilli: s.ratingMilli, netMicroBB: netMicroBB(p.endChips - p.startChips, hand.bigBlind),
      };
      s.open.members.push(member);
      s.ratedHands += 1;
      s.seasonHands += 1;
      s.lastActiveDay = Math.max(s.lastActiveDay ?? day, day);
      effects.push({ type: 'memberAdded', row: {
        block_id: s.open.id, player_id: s.playerId, pool: RATED_POOL, event_id: hand.eventId,
        ordinal: member.ordinal, opponents_milli: opponentsMilli, self_milli: member.selfMilli,
      } });
      if (s.ratedHands === R.provisionalHands) this.post(s, 'provisional', hand.settledMs, effects);
      else if (s.open.members.length === R.blockHands) this.post(s, 'full', hand.settledMs, effects);
    });
    this.events.add(hand.eventId);
    return { status: 'rated', effects };
  }

  /** The player left the table: close his partial block. Idempotent (a second call finds no open block). */
  exit(playerId: string, nowMs: number): RatingEffect[] {
    const s = this.players.get(playerId);
    if (!s) return [];
    const effects: RatingEffect[] = [];
    this.advance(s, nowMs, effects);
    if (s.open) this.post(s, 'exit', nowMs, effects);
    return effects;
  }

  /** Apply all decay days and season rollovers that are due at `nowMs` for every player. Idempotent. */
  tick(nowMs: number): RatingEffect[] {
    const effects: RatingEffect[] = [];
    for (const s of this.sortedPlayers()) this.advance(s, nowMs, effects);
    return effects;
  }

  /**
   * Freeze a season: roll everybody over at the boundary, then rank and award badges. Call after a grace period
   * for in-flight deliveries. Idempotent: a second call returns the stored standings and no effects.
   */
  closeSeason(index: number, nowMs: number): { result: SeasonResult; effects: RatingEffect[] } {
    const known = this.closed.get(index);
    if (known) return { result: clone(known), effects: [] };
    const window = seasonByIndex(index, this.anchorMs);
    if (nowMs < window.endMs) throw new Error(`season ${window.id} still running`);
    const effects: RatingEffect[] = [];
    for (const s of this.sortedPlayers()) this.advance(s, window.endMs, effects);
    const entries: RankEntry[] = [];
    for (const s of this.sortedPlayers()) {
      const f = s.finals[index];
      if (f) entries.push({ playerId: s.playerId, ratingMilli: f.ratingMilli, hands: f.hands });
    }
    const standings = rankSeason(entries);
    for (const r of standings) {
      effects.push({ type: 'finalRank', row: {
        season_id: window.id, pool: RATED_POOL, player_id: r.playerId, rank_no: r.rank, rating_milli: r.ratingMilli,
      } });
      if (r.badge) effects.push({ type: 'badge', row: {
        season_id: window.id, pool: RATED_POOL, player_id: r.playerId, item_id: r.badge, awarded_ms: nowMs,
      } });
    }
    const result = { seasonIndex: index, seasonId: window.id, standings };
    this.closed.set(index, result);
    return { result: clone(result), effects };
  }

  // ------------------------------------------------------------ internals

  private sortedPlayers(): PlayerRating[] {
    return [...this.players.values()].sort((a, b) => (a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0));
  }

  private ensure(playerId: string, seasonIndex: number): PlayerRating {
    let s = this.players.get(playerId);
    if (!s) {
      s = {
        playerId, ratingMilli: START_MILLI, ratedHands: 0, seasonIndex, seasonHands: 0, lastActiveDay: null,
        decayedThroughDay: null, blockCount: 0, open: null, finals: {},
      };
      this.players.set(playerId, s);
    }
    return s;
  }

  protected scoreBlock(_playerId: string, k: number, members: readonly OpenMember[]): number {
    return blockChangeMilli(k, members);
  }

  private post(s: PlayerRating, reason: CloseReason, postedMs: number, effects: RatingEffect[]) {
    const block = s.open;
    if (!block) return;
    const change = this.scoreBlock(s.playerId, block.k, block.members);
    const before = s.ratingMilli;
    s.ratingMilli = before + change;
    s.open = null;
    effects.push({ type: 'blockPosted', blockId: block.id, playerId: s.playerId, reason, postedMs, history: {
      id: `block:${block.id}`, player_id: s.playerId, season_id: seasonId(block.seasonIndex), pool: RATED_POOL,
      kind: 'block', block_id: block.id, day_utc: null, before_milli: before, after_milli: s.ratingMilli, at_ms: postedMs,
    } });
  }

  /**
   * Process due decay days and season boundaries in chronological order up to `toMs`.
   * A decay day d is due once it has fully elapsed: (d + 1) * DAY_MS <= toMs.
   */
  private advance(s: PlayerRating, toMs: number, effects: RatingEffect[]) {
    const grace = R.decay.graceDays;
    for (;;) {
      const boundary = seasonByIndex(s.seasonIndex + 1, this.anchorMs).startMs;
      const boundaryDue = boundary <= toMs;
      let decayDay: number | null = null;
      if (s.lastActiveDay !== null) {
        decayDay = Math.max(s.lastActiveDay + grace + 1, (s.decayedThroughDay ?? -Infinity) + 1);
        if ((decayDay + 1) * DAY_MS > toMs) decayDay = null;
      }
      if (decayDay !== null && (!boundaryDue || (decayDay + 1) * DAY_MS <= boundary)) {
        if (s.open) this.post(s, 'exit', decayDay * DAY_MS, effects); // stale table session, inactive for 8 days
        if (s.ratingMilli <= FLOOR_MILLI) {
          // Nothing to deduct: skip ahead to the last due day of this season in one step.
          const lastDue = Math.floor(toMs / DAY_MS) - 1;
          const seasonLast = utcDay(boundary) - 1;
          s.decayedThroughDay = Math.min(lastDue, seasonLast);
          continue;
        }
        const before = s.ratingMilli;
        s.ratingMilli = decayStep(before);
        s.decayedThroughDay = decayDay;
        const dayStart = decayDay * DAY_MS;
        effects.push({ type: 'decay', history: {
          id: `decay:${s.playerId}:${RATED_POOL}:${decayDay}`, player_id: s.playerId,
          season_id: seasonAt(dayStart, this.anchorMs)!.id, pool: RATED_POOL, kind: 'decay', block_id: null,
          day_utc: decayDay, before_milli: before, after_milli: s.ratingMilli, at_ms: (decayDay + 1) * DAY_MS,
        } });
        continue;
      }
      if (!boundaryDue) return;
      if (s.open) this.post(s, 'season', boundary, effects);
      s.finals[s.seasonIndex] = { ratingMilli: s.ratingMilli, hands: s.seasonHands };
      const before = s.ratingMilli;
      s.ratingMilli = softReset(before);
      s.seasonIndex += 1;
      s.seasonHands = 0;
      const next = seasonId(s.seasonIndex);
      effects.push({ type: 'reset', history: {
        id: `reset:${s.playerId}:${RATED_POOL}:${next}`, player_id: s.playerId, season_id: next, pool: RATED_POOL,
        kind: 'reset', block_id: null, day_utc: null, before_milli: before, after_milli: s.ratingMilli, at_ms: boundary,
      } });
    }
  }
}
