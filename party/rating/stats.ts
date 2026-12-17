/**
 * Per-hand and aggregate player statistics (Schritt 2B, Abschnitt 3). Pure functions, no I/O.
 *
 * Rules (docs/PokerTable_Claude_Uebergabe_V3.md, "Offene Produktentscheidungen"):
 * - Net chips of a hand = end - start of THAT hand. Refills/top-ups happen between hands and only move the next
 *   hand's start stack, so they never show up as a win.
 * - An uncalled return (`returned`) gives back the player's own chips. It is neither a win nor an award.
 * - Net BB per hand uses the big blind in force for that hand and is rounded to micro-BB (1e-6 BB), half away
 *   from zero, which matches SQLite's round() in the `hand_stats` view.
 * - BB/100 = 100 x sum(net BB) / hands.
 * - Profitable session = net > 0 and at least one hand.
 * - W$SD: a showdown counts once as won when the player received any main/side pot share (split included).
 * - Missing denominators yield null; the UI renders null as "–".
 */

export interface PotAward { potNo: number; playerId: string; chips: number }

export interface HandPlayerInput {
  playerId: string;
  startChips: number;
  /** Gross chips put into the pot during the hand (blinds, antes, bets, calls). */
  committed: number;
  /** Uncalled part handed back to the same player. Not a win. */
  returned: number;
  /** The player was still in the hand when cards were compared. */
  showdown: boolean;
  /** Optional cross-check. Derived as start - committed + returned + awards when omitted. */
  endChips?: number;
}

export interface HandStatsInput {
  eventId: string;
  startedMs: number;
  bigBlind: number;
  players: HandPlayerInput[];
  awards: PotAward[];
  /** Build 1 and the 2B target system run without rake. Kept explicit so conservation stays checkable. */
  rake?: number;
}

export interface PlayerHandStats {
  eventId: string;
  playerId: string;
  startedMs: number;
  startChips: number;
  endChips: number;
  netChips: number;
  netMicroBB: number;
  showdown: boolean;
  /** Received at least one pot share. Pure returns never set this. */
  wonPot: boolean;
  wonAtShowdown: boolean;
}

const isChipCount = (x: number) => Number.isSafeInteger(x) && x >= 0;

/** Round half away from zero (SQLite round() semantics for the values we store). */
export function roundHalfAway(x: number): number {
  return x < 0 ? -Math.round(-x) : Math.round(x);
}

export function netMicroBB(netChips: number, bigBlind: number): number {
  if (!(bigBlind > 0)) throw new Error('big blind must be positive');
  return roundHalfAway((netChips * 1_000_000) / bigBlind);
}

/** Returns a list of violations; empty means the hand is internally consistent. */
export function validateHand(input: HandStatsInput): string[] {
  const errors: string[] = [];
  if (!(Number.isSafeInteger(input.bigBlind) && input.bigBlind > 0)) errors.push('bigBlind');
  const ids = new Set<string>();
  for (const p of input.players) {
    if (ids.has(p.playerId)) errors.push(`duplicate player ${p.playerId}`);
    ids.add(p.playerId);
    if (![p.startChips, p.committed, p.returned].every(isChipCount)) errors.push(`chips ${p.playerId}`);
    if (p.committed > p.startChips) errors.push(`committed>start ${p.playerId}`);
    if (p.returned > p.committed) errors.push(`returned>committed ${p.playerId}`);
  }
  const potKeys = new Set<string>();
  for (const a of input.awards) {
    if (!ids.has(a.playerId)) errors.push(`award to non-participant ${a.playerId}`);
    if (!(Number.isSafeInteger(a.chips) && a.chips > 0)) errors.push(`award chips ${a.playerId}`);
    if (!(Number.isSafeInteger(a.potNo) && a.potNo >= 0)) errors.push(`pot number ${a.potNo}`);
    const key = `${a.potNo}:${a.playerId}`;
    if (potKeys.has(key)) errors.push(`duplicate award ${key}`);
    potKeys.add(key);
  }
  const rake = input.rake === undefined ? 0 : input.rake;
  if (!Number.isSafeInteger(rake) || rake < 0) errors.push('rake');
  const committed = input.players.reduce((s, p) => s + p.committed, 0);
  const paid = input.players.reduce((s, p) => s + p.returned, 0) + input.awards.reduce((s, a) => s + a.chips, 0);
  if (committed !== paid + rake) errors.push(`conservation committed=${committed} paid=${paid} rake=${rake}`);
  for (const p of input.players) {
    if (p.endChips === undefined) continue;
    const won = input.awards.filter(a => a.playerId === p.playerId).reduce((s, a) => s + a.chips, 0);
    if (p.endChips !== p.startChips - p.committed + p.returned + won) errors.push(`endChips ${p.playerId}`);
  }
  return errors;
}

export function handStats(input: HandStatsInput): PlayerHandStats[] {
  const errors = validateHand(input);
  if (errors.length) throw new Error(`invalid hand ${input.eventId}: ${errors.join(', ')}`);
  return input.players.map(p => {
    const shares = input.awards.filter(a => a.playerId === p.playerId);
    const won = shares.reduce((s, a) => s + a.chips, 0);
    const endChips = p.startChips - p.committed + p.returned + won;
    const netChips = endChips - p.startChips;
    return {
      eventId: input.eventId, playerId: p.playerId, startedMs: input.startedMs,
      startChips: p.startChips, endChips, netChips, netMicroBB: netMicroBB(netChips, input.bigBlind),
      showdown: p.showdown, wonPot: shares.length > 0, wonAtShowdown: p.showdown && shares.length > 0,
    };
  });
}

export interface SessionSummary {
  visitId: string;
  hands: number;
  netChips: number;
  netMicroBB: number;
  profitable: boolean;
  /** Only closed visits count as sessions in lifetime totals (exit is the counting moment). */
  closed: boolean;
}

export function summarizeSession(visitId: string, hands: PlayerHandStats[], closed: boolean): SessionSummary {
  const netChips = hands.reduce((s, h) => s + h.netChips, 0);
  return {
    visitId, hands: hands.length, netChips, netMicroBB: hands.reduce((s, h) => s + h.netMicroBB, 0),
    profitable: hands.length >= 1 && netChips > 0, closed,
  };
}

/**
 * Season quota for sessions spanning a season boundary: split by hand start into one part per season. Each
 * part is a session of its season (its own net decides profitability). The lifetime profile still counts the
 * visit once, at the real exit, via `summarizeSession`.
 */
export function splitSessionBySeason(
  visitId: string, hands: PlayerHandStats[], seasonOf: (ms: number) => string | null,
): Map<string, SessionSummary> {
  const parts = new Map<string, PlayerHandStats[]>();
  for (const h of hands) {
    const season = seasonOf(h.startedMs);
    if (season === null) continue;
    parts.set(season, [...(parts.get(season) ?? []), h]);
  }
  return new Map([...parts].map(([season, list]) => [season, summarizeSession(visitId, list, true)]));
}

export interface AggregateStats {
  hands: number;
  netChips: number;
  netMicroBB: number;
  bbPer100: number | null;
  showdowns: number;
  showdownWins: number;
  /** Share of showdowns with a pot share, 0..1. */
  wsd: number | null;
  sessions: number;
  profitableSessions: number;
  profitableShare: number | null;
}

export function aggregate(hands: PlayerHandStats[], sessions: SessionSummary[] = []): AggregateStats {
  const netMicro = hands.reduce((s, h) => s + h.netMicroBB, 0);
  const showdowns = hands.filter(h => h.showdown).length;
  const showdownWins = hands.filter(h => h.wonAtShowdown).length;
  const counted = sessions.filter(s => s.closed);
  const profitable = counted.filter(s => s.profitable).length;
  return {
    hands: hands.length,
    netChips: hands.reduce((s, h) => s + h.netChips, 0),
    netMicroBB: netMicro,
    bbPer100: hands.length ? (100 * netMicro) / 1_000_000 / hands.length : null,
    showdowns, showdownWins,
    wsd: showdowns ? showdownWins / showdowns : null,
    sessions: counted.length,
    profitableSessions: profitable,
    profitableShare: counted.length ? profitable / counted.length : null,
  };
}

/** Display helper: null becomes the dash the UI shows for missing denominators. */
export function formatStat(value: number | null, digits = 1, unit = ''): string {
  if (value === null || !Number.isFinite(value)) return '–';
  return value.toFixed(digits) + unit;
}
