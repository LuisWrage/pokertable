/**
 * Season-1 leaderboard (test phase): a deterministic field of 24 season players across all ranks, with the local
 * player sorted in live by RP. Swappable for a server leaderboard later without UI changes.
 */
import { getRankForRp, type SeasonRank } from './tiers';

export interface LeaderboardSeed {
  id: string;
  name: string;
  rp: number;
  netBb: number;
}

export interface LeaderboardRow {
  position: number;
  playerId: string;
  name: string;
  rp: number;
  netBb: number;
  rank: SeasonRank;
  isYou: boolean;
}

export const SEASON_LABEL = 'Season 1';

/** Short, ordinary player names (no bot look), RP spread from Meister down to Bronze. */
const FIELD: ReadonlyArray<[string, number, number]> = [
  ['Jonas', 3480, 812.5],
  ['Mei', 3215, 744],
  ['Felix', 2990, 690.5],
  ['Aiko', 2810, 655],
  ['Lena', 2475, 571.5],
  ['Tobi', 2240, 502],
  ['Rina', 2015, 468.5],
  ['Malte', 1820, 421],
  ['Sven', 1660, 380.5],
  ['Hiro', 1490, 342],
  ['Clara', 1310, 301.5],
  ['Nils', 1120, 259],
  ['Emi', 960, 221.5],
  ['Paul', 845, 194],
  ['Yara', 705, 162.5],
  ['Ben', 580, 133],
  ['Saki', 455, 104.5],
  ['Ole', 370, 85],
  ['Ida', 290, 66.5],
  ['Kai', 210, 48],
  ['Mara', 145, 33.5],
  ['Finn', 90, 20.5],
  ['Noa', 40, 9],
  ['Theo', 15, 3.5],
];

export const SEASON_FIELD: readonly LeaderboardSeed[] = FIELD.map(([name, rp, netBb], i) => ({
  id: `s1-${i + 1}`,
  name,
  rp,
  netBb,
}));

export interface LocalPlayerEntry {
  playerId: string;
  name: string;
  rp: number;
  netBb: number;
}

/**
 * Full table with positions. Equal RP: the seeded player keeps the higher place (the local player has to pass them).
 * Ranks use the position, so Meister needs Diamant RP and a top-25 place.
 */
export function buildSeasonLeaderboard(local: LocalPlayerEntry | null, field: readonly LeaderboardSeed[] = SEASON_FIELD): LeaderboardRow[] {
  const entries = field.map((f) => ({ playerId: f.id, name: f.name, rp: f.rp, netBb: f.netBb, isYou: false }));
  if (local) entries.push({ playerId: local.playerId, name: local.name || 'Du', rp: Math.max(0, local.rp), netBb: local.netBb, isYou: true });
  entries.sort((a, b) => b.rp - a.rp || Number(a.isYou) - Number(b.isYou));
  return entries.map((e, i) => ({ ...e, position: i + 1, rank: getRankForRp(e.rp, i + 1) }));
}

/** Position of the local player (1-based), or null when absent. */
export function localPosition(rows: readonly LeaderboardRow[]): number | null {
  return rows.find((r) => r.isYou)?.position ?? null;
}
