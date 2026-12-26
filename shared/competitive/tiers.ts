/**
 * Competitive mode: the four 6-max stake tiers and the six season ranks.
 * Pure data, shared by the server room (party/table/) and the client (lobby, table HUD).
 */

export type TierId = 'basalt' | 'aizome' | 'hinoki' | 'shogun';

export interface CompetitiveTier {
  id: TierId;
  name: string;
  smallBlind: number;
  bigBlind: number;
  minBuyIn: number;
  maxBuyIn: number;
  /** Season RP needed to unlock the tier. */
  unlockRp: number;
  /** RP per won big blind (×0.5 base). */
  rpMultiplier: number;
  /** Share of the RP a lost big blind takes, measured against what a won one brings. The higher the stake, the stricter. */
  lossMultiplier: number;
  /** Full orbits a player commits to (6-max). */
  requiredOrbits: number;
  /** Active hands until a penalty-free exit (= orbits × 6). */
  requiredActiveHands: number;
  /** RP deducted for an early leave / AFK kick before the commitment is met. */
  leaveRpPenalty: number;
  iconPath: string;
  accentColor: string;
}

/** Fixed table size of every competitive table. */
export const COMPETITIVE_MAX_SEATS = 6;
/** Fixed shot clock per decision, seconds. */
export const COMPETITIVE_SHOT_CLOCK_SEC = 20;

/**
 * The RP numbers belong together (luis, 2026-12-26: "dass das alles in so einem Verhältnis miteinander passt"). Counted with
 * sessions of the bots at a real Basalt table, refills included, a middling player needs about 9 sessions to Silber, 32 to
 * Gold and 140 to Platin. A lost stack takes 20, 50, 88 and 150 RP; the refill (refill.ts) about a fifth of that on top.
 */
export const COMPETITIVE_TIERS: readonly CompetitiveTier[] = [
  {
    id: 'basalt',
    name: 'Basalt',
    smallBlind: 10,
    bigBlind: 20,
    minBuyIn: 1_000,
    maxBuyIn: 2_000,
    unlockRp: 0,
    rpMultiplier: 2.0,
    lossMultiplier: 0.2,
    requiredOrbits: 3,
    requiredActiveHands: 18,
    leaveRpPenalty: 15,
    iconPath: '/assets/competitive/tier-basalt.svg',
    accentColor: '#8C95A4',
  },
  {
    id: 'aizome',
    name: 'Aizome',
    smallBlind: 25,
    bigBlind: 50,
    minBuyIn: 2_500,
    maxBuyIn: 5_000,
    unlockRp: 300,
    rpMultiplier: 2.0,
    lossMultiplier: 0.5,
    requiredOrbits: 3,
    requiredActiveHands: 18,
    leaveRpPenalty: 25,
    iconPath: '/assets/competitive/tier-aizome.svg',
    accentColor: '#5E86B8',
  },
  {
    id: 'hinoki',
    name: 'Hinoki',
    smallBlind: 100,
    bigBlind: 200,
    minBuyIn: 10_000,
    maxBuyIn: 20_000,
    unlockRp: 800,
    rpMultiplier: 2.2,
    lossMultiplier: 0.8,
    requiredOrbits: 4,
    requiredActiveHands: 24,
    leaveRpPenalty: 40,
    iconPath: '/assets/competitive/tier-hinoki.svg',
    accentColor: '#C9B393',
  },
  {
    id: 'shogun',
    name: 'Shogun',
    smallBlind: 250,
    bigBlind: 500,
    minBuyIn: 25_000,
    maxBuyIn: 50_000,
    unlockRp: 1_600,
    rpMultiplier: 3.0,
    lossMultiplier: 1.0,
    requiredOrbits: 4,
    requiredActiveHands: 24,
    leaveRpPenalty: 60,
    iconPath: '/assets/competitive/tier-shogun.svg',
    accentColor: '#D65A4F',
  },
];

const TIER_IDS: readonly TierId[] = COMPETITIVE_TIERS.map((t) => t.id);

export function isTierId(v: unknown): v is TierId {
  return typeof v === 'string' && (TIER_IDS as readonly string[]).includes(v);
}

export function getTier(id: TierId): CompetitiveTier {
  const t = COMPETITIVE_TIERS.find((x) => x.id === id);
  if (!t) throw new Error(`Unknown tier ${id}`);
  return t;
}

/** The highest tier these RP open. Each tier is the table of a league: Bronze, Silber, Gold, and from Platin on. */
export function highestTierFor(rp: number): CompetitiveTier {
  return COMPETITIVE_TIERS.filter((t) => rp >= t.unlockRp).at(-1) ?? COMPETITIVE_TIERS[0];
}

export type RpRates = Pick<CompetitiveTier, 'rpMultiplier' | 'lossMultiplier'>;

/**
 * What a session at this tier counts for somebody who sits down with `rp`. Below the own league a win brings half and a
 * loss counts as strictly as at the own table: the easy start is for those who need it, nobody climbs on it.
 */
export function rpRates(tier: CompetitiveTier, rp: number): RpRates {
  const own = highestTierFor(rp);
  if (own.unlockRp <= tier.unlockRp) return { rpMultiplier: tier.rpMultiplier, lossMultiplier: tier.lossMultiplier };
  return { rpMultiplier: tier.rpMultiplier / 2, lossMultiplier: own.lossMultiplier };
}

/* ------------------------------------------------------------------------------------------ */
/* Season ranks                                                                                */
/* ------------------------------------------------------------------------------------------ */

export type RankId = 'bronze' | 'silber' | 'gold' | 'platin' | 'diamant' | 'meister';

export interface SeasonRank {
  id: RankId;
  name: string;
  minRp: number;
  iconPath: string;
  accentColor: string;
}

/** Meister needs Diamant RP plus a leaderboard place in the top 25. */
export const MEISTER_TOP_N = 25;

export const SEASON_RANKS: readonly SeasonRank[] = [
  { id: 'bronze', name: 'Bronze', minRp: 0, iconPath: '/assets/competitive/rank-bronze.svg', accentColor: '#A87654' },
  { id: 'silber', name: 'Silber', minRp: 300, iconPath: '/assets/competitive/rank-silber.svg', accentColor: '#B5BECB' },
  { id: 'gold', name: 'Gold', minRp: 800, iconPath: '/assets/competitive/rank-gold.svg', accentColor: '#CFA95E' },
  { id: 'platin', name: 'Platin', minRp: 1_600, iconPath: '/assets/competitive/rank-platin.svg', accentColor: '#8FBAB3' },
  { id: 'diamant', name: 'Diamant', minRp: 2_600, iconPath: '/assets/competitive/rank-diamant.svg', accentColor: '#7AA2D8' },
  { id: 'meister', name: 'Meister', minRp: 2_600, iconPath: '/assets/competitive/rank-meister.svg', accentColor: '#D65A4F' },
];

export function getRank(id: RankId): SeasonRank {
  return SEASON_RANKS.find((r) => r.id === id)!;
}

/**
 * Season rank for an RP total. `leaderboardPosition` is 1-based (null = unknown / unranked): Meister is Diamant RP
 * plus a top-25 place.
 */
export function getRankForRp(rp: number, leaderboardPosition: number | null = null): SeasonRank {
  const points = Math.max(0, rp);
  if (points >= getRank('diamant').minRp && leaderboardPosition !== null && leaderboardPosition >= 1 && leaderboardPosition <= MEISTER_TOP_N) {
    return getRank('meister');
  }
  let best = getRank('bronze');
  for (const r of SEASON_RANKS) {
    if (r.id === 'meister') continue;
    if (points >= r.minRp) best = r;
  }
  return best;
}

/** The better of two leagues; null = none reached yet. */
export function betterRank(a: RankId | null, b: RankId | null): RankId | null {
  const at = (id: RankId | null) => SEASON_RANKS.findIndex((r) => r.id === id);
  return at(b) > at(a) ? b : a;
}

/** Progress towards the next RP rank (Diamant is the last RP step; Meister depends on the leaderboard). */
export function rankProgress(rp: number): { current: SeasonRank; next: SeasonRank | null; fraction: number; missingRp: number } {
  const current = getRankForRp(rp, null);
  const ladder = SEASON_RANKS.filter((r) => r.id !== 'meister');
  const idx = ladder.findIndex((r) => r.id === current.id);
  const next = ladder[idx + 1] ?? null;
  if (!next) return { current, next: null, fraction: 1, missingRp: 0 };
  const span = next.minRp - current.minRp;
  const into = Math.max(0, rp) - current.minRp;
  return { current, next, fraction: Math.min(1, Math.max(0, into / span)), missingRp: Math.max(0, next.minRp - Math.max(0, rp)) };
}
