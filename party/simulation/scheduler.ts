/**
 * Background simulation of FREE AI profiles in the isolated 'simulation' pool.
 * NOT ACTIVE: nothing in the live worker calls this yet.
 *
 * Separation guarantees (see docs/archiv/PokerTable_Claude_Start_2B.md):
 * - Only profiles in state 'idle' may start a simulated session. 'live' profiles (sitting at a practice table)
 *   and 'retired' ones are never touched. A profile has at most one active participation (state 'simulating'
 *   with exactly one tableId).
 * - Every produced hand carries pool 'simulation'. Nothing here is a human, an online player, a sale, a real
 *   badge or a ranked rating; `simulationSummary` says so explicitly for any consumer that builds counters.
 *
 * Time and work bounds:
 * - `runSlice(state, nowMs, opts)` advances from the stored server clock `state.clockMs` to `nowMs`. It never
 *   uses Date.now or timers; the caller (a Durable Object alarm) passes its clock.
 * - Backlog cap: if the stored clock is more than `maxBacklogMs` (default 15 min) behind, the older part of the
 *   outage is dropped. No hands are invented for it; timers that fell into the gap are clamped to the start of
 *   the retained window. `skippedMs` reports the dropped span.
 * - Work cap: at most `maxEventsPerSlice` events per call. When hit, the clock stops at the last processed event
 *   (`truncated: true`); the next call continues from there, still subject to the backlog cap.
 * - Deterministic: the seeded RNG state is part of the persisted state, and events are processed in a total
 *   order (time, kind, id). Splitting one slice into several (below the caps) yields the same result.
 */
import { balancing } from '../config/balancing.config';
import { profileName } from '../botProfile';
import { nextFloat, type RngState } from '../../shared/utils/seededRandom';
import { nextInt, rngFn, rngState } from './rng';

const SIM = balancing.simulation;
const PROFILES = balancing.profiles;
const TABLE = balancing.publicTable;
const STACKS = balancing.stacks;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export type Archetype = keyof typeof balancing.profiles.stylePct;
export type ProfileState = 'idle' | 'live' | 'simulating' | 'retired';

export interface SimProfile {
  id: string;
  name: string;
  nameKey: string;
  archetype: Archetype;
  state: ProfileState;
  createdMs: number;
  expiresMs: number;
  handLimit: number;
  handsDone: number;
  /** Hands for the current session (18..65 like ai_profiles.session_limit), null while not seated. */
  sessionLimit: number | null;
  sessionHands: number;
  nextActiveMs: number;
  tableId: string | null;
  lastTableId: string | null;
  chips: number;
}

export interface SimTable {
  id: string;
  seats: Array<string | null>;
  bigBlind: number;
  handNo: number;
  nextHandMs: number | null;
}

export interface SchedulerState {
  version: 1;
  pool: 'simulation';
  clockMs: number;
  nextPlanMs: number;
  rng: RngState;
  counter: number;
  profiles: Record<string, SimProfile>;
  tables: Record<string, SimTable>;
  /** nameKey -> lock end (ms). Retired names stay blocked for balancing.profiles.nameLockDays. */
  nameLocks: Record<string, number>;
}

export interface SchedulerOptions {
  /** Non-retired simulation profiles to keep available. */
  poolSize: number;
  /** Concurrently seated profiles at the daily peak (activity factor 1). */
  maxConcurrent: number;
  maxBacklogMs: number;
  maxEventsPerSlice: number;
  planEveryMs: number;
  /** Arrivals and new profiles per planning tick, keeps every tick bounded. */
  maxJoinsPerPlan: number;
  maxCreatesPerPlan: number;
  bigBlind: number;
  /** Offline span after a 'logout' session end. Proposal, not in balancing.config. */
  logoutMs: readonly [number, number];
  /** External name check (live human names, global reserved_names). Normalised key in, true = taken. */
  isNameTaken?: (nameKey: string) => boolean;
}

export const DEFAULT_SCHEDULER: SchedulerOptions = {
  poolSize: 48, maxConcurrent: 30, maxBacklogMs: 15 * 60_000, maxEventsPerSlice: 2_000, planEveryMs: 60_000,
  maxJoinsPerPlan: 4, maxCreatesPerPlan: 6, bigBlind: 10, logoutMs: [2 * HOUR_MS, 10 * HOUR_MS],
};

export interface SimHand {
  handId: string;
  pool: 'simulation';
  tableId: string;
  startedMs: number;
  bigBlind: number;
  results: Array<{ profileId: string; kind: 'ai'; startChips: number; endChips: number }>;
}

export type SimEvent =
  | { type: 'created'; at: number; profileId: string; name: string }
  | { type: 'joined'; at: number; profileId: string; tableId: string }
  | { type: 'left'; at: number; profileId: string; tableId: string; reason: 'switch' | 'pause' | 'logout' | 'retired' }
  | { type: 'retired'; at: number; profileId: string; nameLockedUntil: number }
  | { type: 'tableOpened' | 'tableClosed'; at: number; tableId: string };

export interface SliceResult {
  state: SchedulerState;
  hands: SimHand[];
  events: SimEvent[];
  skippedMs: number;
  truncated: boolean;
}

// ---------------------------------------------------------------- Europe/Berlin daily curve

function lastSundayUtc(year: number, month: number): number {
  const last = new Date(Date.UTC(year, month + 1, 0));
  return Date.UTC(year, month, last.getUTCDate() - last.getUTCDay(), 1); // 01:00 UTC switch
}

/** UTC offset of Europe/Berlin in ms (EU rule: CEST from last Sunday of March to last Sunday of October). */
export function berlinOffsetMs(ms: number): number {
  const year = new Date(ms).getUTCFullYear();
  return ms >= lastSundayUtc(year, 2) && ms < lastSundayUtc(year, 9) ? 2 * HOUR_MS : HOUR_MS;
}

/** Local hour (fractional, 0..24) in Europe/Berlin. */
export function berlinHour(ms: number): number {
  const local = ms + berlinOffsetMs(ms);
  return (((local % DAY_MS) + DAY_MS) % DAY_MS) / HOUR_MS;
}

/** Share of `maxConcurrent` that should be seated: peak 1, quiet 0.15, otherwise 0.5. */
export function activityFactor(ms: number): number {
  const h = berlinHour(ms);
  const [p0, p1] = SIM.peakHours, [q0, q1] = SIM.quietHours;
  if (h >= p0 && h < p1) return 1;
  if (h >= q0 && h < q1) return 0.15;
  return 0.5;
}

// ---------------------------------------------------------------- state

export const normalizeName = (s: string) => s.trim().toLowerCase();

export function initScheduler(seed: number, nowMs: number): SchedulerState {
  return {
    version: 1, pool: 'simulation', clockMs: nowMs, nextPlanMs: nowMs, rng: rngState(seed), counter: 0,
    profiles: {}, tables: {}, nameLocks: {},
  };
}

export function checkInvariants(state: SchedulerState): string[] {
  const errors: string[] = [];
  const seatedAt = new Map<string, string>();
  for (const t of Object.values(state.tables)) {
    if (t.seats.length !== TABLE.seats) errors.push(`table ${t.id} capacity`);
    for (const id of t.seats) {
      if (id === null) continue;
      if (seatedAt.has(id)) errors.push(`profile ${id} seated twice`);
      seatedAt.set(id, t.id);
    }
  }
  for (const p of Object.values(state.profiles)) {
    const at = seatedAt.get(p.id);
    if ((p.state === 'simulating') !== (at !== undefined)) errors.push(`profile ${p.id} state ${p.state}`);
    if (at !== undefined && p.tableId !== at) errors.push(`profile ${p.id} table`);
  }
  const live = Object.values(state.profiles).filter(p => p.state !== 'retired').map(p => p.nameKey);
  if (new Set(live).size !== live.length) errors.push('duplicate live name');
  return errors;
}

/** Counters for dashboards. Simulation never counts as humans, sales, badges or ranked play. */
export function simulationSummary(state: SchedulerState) {
  const ps = Object.values(state.profiles);
  return {
    pool: 'simulation' as const, countsAsHumanOnline: false as const, countsForSales: false as const,
    countsForBadges: false as const, countsForRanked: false as const,
    seatedProfiles: ps.filter(p => p.state === 'simulating').length,
    availableProfiles: ps.filter(p => p.state === 'idle').length,
    tables: Object.keys(state.tables).length,
  };
}

// ---------------------------------------------------------------- slice

interface Ctx { s: SchedulerState; o: SchedulerOptions; hands: SimHand[]; events: SimEvent[] }

const between = (rng: RngState, [lo, hi]: readonly [number, number]) => nextInt(rng, lo, hi);

function weightedArchetype(rng: RngState): Archetype {
  const entries = Object.entries(PROFILES.stylePct) as Array<[Archetype, number]>;
  let r = nextFloat(rng) * entries.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of entries) if ((r -= w) < 0) return k;
  return entries[entries.length - 1]![0];
}

function sortedProfiles(s: SchedulerState): SimProfile[] {
  return Object.values(s.profiles).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function sortedTables(s: SchedulerState): SimTable[] {
  return Object.values(s.tables).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function handInterval(rng: RngState): number {
  // Each hand runs at a pace drawn from 15..40 hands/hour, so every interval lies in [90 s, 240 s].
  const [lo, hi] = SIM.handsPerHour;
  return Math.round(HOUR_MS / (lo + nextFloat(rng) * (hi - lo)));
}

function retire(c: Ctx, p: SimProfile, t: number) {
  const until = t + PROFILES.nameLockDays * DAY_MS;
  p.state = 'retired';
  p.tableId = null;
  p.sessionLimit = null;
  c.s.nameLocks[p.nameKey] = Math.max(c.s.nameLocks[p.nameKey] ?? 0, until);
  c.events.push({ type: 'retired', at: t, profileId: p.id, nameLockedUntil: until });
}

function exhausted(p: SimProfile, t: number) {
  return p.handsDone >= p.handLimit || t >= p.expiresMs;
}

function unseat(c: Ctx, p: SimProfile, t: number, reason: 'switch' | 'pause' | 'logout' | 'retired') {
  const table = p.tableId ? c.s.tables[p.tableId] : undefined;
  if (table) table.seats = table.seats.map(id => (id === p.id ? null : id));
  c.events.push({ type: 'left', at: t, profileId: p.id, tableId: p.tableId ?? '', reason });
  p.lastTableId = p.tableId;
  p.tableId = null;
  p.sessionHands = 0;
  p.sessionLimit = null;
  if (reason === 'retired') return retire(c, p, t);
  p.state = 'idle';
  const rng = c.s.rng;
  p.nextActiveMs = reason === 'switch' ? t
    : reason === 'pause' ? t + between(rng, PROFILES.breakSeconds) * 1000
    : t + between(rng, c.o.logoutMs);
}

function plan(c: Ctx, t: number) {
  const { s, o } = c;
  const rng = s.rng;
  for (const [key, until] of Object.entries(s.nameLocks)) if (until <= t) delete s.nameLocks[key];
  for (const p of sortedProfiles(s)) if (p.state === 'idle' && exhausted(p, t)) retire(c, p, t);

  // Keep the pool stocked with fresh profiles; names avoid live profiles, locks and external holders.
  let alive = Object.values(s.profiles).filter(p => p.state !== 'retired').length;
  for (let n = 0; alive < o.poolSize && n < o.maxCreatesPerPlan; n++, alive++) {
    const used = new Set<string>([
      ...Object.values(s.profiles).filter(p => p.state !== 'retired').map(p => p.nameKey),
      ...Object.keys(s.nameLocks),
    ]);
    // profileName only calls has(); the external check cannot be enumerated, so wrap it.
    const taken = { has: (k: string) => used.has(k) || (o.isNameTaken?.(k) ?? false) } as Pick<Set<string>, 'has'> as Set<string>;
    const name = profileName(taken, normalizeName, rngFn(rng));
    const id = `sim-p${++s.counter}`;
    s.profiles[id] = {
      id, name, nameKey: normalizeName(name), archetype: weightedArchetype(rng), state: 'idle', createdMs: t,
      expiresMs: t + between(rng, PROFILES.simulation.lifetimeHours) * HOUR_MS,
      handLimit: between(rng, PROFILES.simulation.hands), handsDone: 0, sessionLimit: null, sessionHands: 0,
      nextActiveMs: t + nextInt(rng, 0, 30) * 60_000, tableId: null, lastTableId: null,
      chips: STACKS.startBB * o.bigBlind,
    };
    c.events.push({ type: 'created', at: t, profileId: id, name });
  }

  // Seat idle profiles up to the curve target. Fill the fullest table below the 5/6 target first (preferring a
  // different table than the one just left) and open a new 6-max table only when every table is at target.
  const target = Math.round(o.maxConcurrent * activityFactor(t));
  let active = Object.values(s.profiles).filter(p => p.state === 'simulating').length;
  const ready = sortedProfiles(s).filter(p => p.state === 'idle' && p.nextActiveMs <= t)
    .sort((a, b) => a.nextActiveMs - b.nextActiveMs || (a.id < b.id ? -1 : 1));
  for (let n = 0; n < ready.length && active < target && n < o.maxJoinsPerPlan; n++, active++) {
    const p = ready[n]!;
    const open = sortedTables(s).filter(tb => tb.seats.filter(Boolean).length < TABLE.target);
    const fitting = open.filter(tb => tb.id !== p.lastTableId);
    let table = (fitting.length ? fitting : open)
      .sort((a, b) => b.seats.filter(Boolean).length - a.seats.filter(Boolean).length)[0];
    if (!table) {
      const id = `sim-t${++s.counter}`;
      table = { id, seats: Array(TABLE.seats).fill(null), bigBlind: o.bigBlind, handNo: 0, nextHandMs: null };
      s.tables[id] = table;
      c.events.push({ type: 'tableOpened', at: t, tableId: id });
    }
    table.seats[table.seats.indexOf(null)] = p.id;
    p.state = 'simulating';
    p.tableId = table.id;
    p.sessionHands = 0;
    p.sessionLimit = between(rng, TABLE.aiHands);
    c.events.push({ type: 'joined', at: t, profileId: p.id, tableId: table.id });
    if (table.nextHandMs === null && table.seats.filter(Boolean).length >= 2) table.nextHandMs = t + handInterval(rng);
  }
  for (const tb of sortedTables(s)) {
    if (tb.seats.every(x => x === null)) {
      delete s.tables[tb.id];
      c.events.push({ type: 'tableClosed', at: t, tableId: tb.id });
    }
  }
  s.nextPlanMs = t + o.planEveryMs;
}

function playHand(c: Ctx, table: SimTable, t: number) {
  const { s } = c;
  const rng = s.rng;
  const ids = table.seats.filter((x): x is string => x !== null);
  if (ids.length < 2) { table.nextHandMs = null; return; }
  const bb = table.bigBlind;
  const players = ids.map(id => s.profiles[id]!);
  // Refill between hands (not part of the hand result), as in balancing.stacks.
  for (const p of players) if (p.chips < STACKS.refillBelowBB * bb) p.chips = STACKS.startBB * bb;
  const start = players.map(p => p.chips);
  const contest = players.length === 2 ? players : players.filter(() => nextFloat(rng) < 0.45);
  const contestants = contest.length >= 2 ? contest : players.slice(0, 2);
  const stake = Math.min(...contestants.map(p => p.chips), Math.max(bb, Math.round(bb * (1 + nextFloat(rng) * 12))));
  const winner = contestants[nextInt(rng, 0, contestants.length - 1)]!;
  for (const p of contestants) p.chips -= stake;
  winner.chips += stake * contestants.length;
  table.handNo += 1;
  c.hands.push({
    handId: `${table.id}-h${table.handNo}`, pool: 'simulation', tableId: table.id, startedMs: t, bigBlind: bb,
    results: players.map((p, i) => ({ profileId: p.id, kind: 'ai', startChips: start[i]!, endChips: p.chips })),
  });
  for (const p of players) {
    p.handsDone += 1;
    p.sessionHands += 1;
    if (exhausted(p, t)) { unseat(c, p, t, 'retired'); continue; }
    if (p.sessionHands >= (p.sessionLimit ?? Infinity)) {
      const r = nextFloat(rng) * 100;
      const { switch: sw, pause } = PROFILES.endSessionPct;
      unseat(c, p, t, r < sw ? 'switch' : r < sw + pause ? 'pause' : 'logout');
    }
  }
  table.nextHandMs = table.seats.filter(Boolean).length >= 2 ? t + handInterval(rng) : null;
}

export function runSlice(input: SchedulerState, nowMs: number, opts: Partial<SchedulerOptions> = {}): SliceResult {
  const o: SchedulerOptions = { ...DEFAULT_SCHEDULER, ...opts };
  const s = structuredClone(input);
  const c: Ctx = { s, o, hands: [], events: [] };
  if (!(nowMs > s.clockMs)) return { state: s, hands: [], events: [], skippedMs: 0, truncated: false };

  let skippedMs = 0;
  const from = Math.max(s.clockMs, nowMs - o.maxBacklogMs);
  if (from > s.clockMs) {
    skippedMs = from - s.clockMs;
    s.nextPlanMs = Math.max(s.nextPlanMs, from);
    for (const tb of Object.values(s.tables)) if (tb.nextHandMs !== null) tb.nextHandMs = Math.max(tb.nextHandMs, from);
    s.clockMs = from;
  }

  let processed = 0;
  for (;;) {
    // Total order: time, then planning before hands, then table id.
    let next: { at: number; table: SimTable | null } = { at: s.nextPlanMs, table: null };
    for (const tb of sortedTables(s)) {
      if (tb.nextHandMs !== null && tb.nextHandMs < next.at) next = { at: tb.nextHandMs, table: tb };
    }
    if (next.at > nowMs) break;
    if (processed >= o.maxEventsPerSlice) {
      return { state: s, hands: c.hands, events: c.events, skippedMs, truncated: true };
    }
    if (next.table) playHand(c, next.table, next.at);
    else plan(c, next.at);
    s.clockMs = next.at;
    processed += 1;
  }
  s.clockMs = nowMs;
  return { state: s, hands: c.hands, events: c.events, skippedMs, truncated: false };
}
