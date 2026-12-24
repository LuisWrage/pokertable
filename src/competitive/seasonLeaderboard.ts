/**
 * Season leaderboard (test phase): the simulated season field (`seasonField.ts`) with the local player sorted in
 * live by RP. Swappable for a server leaderboard later without UI changes.
 */
import { seasonFieldAt, type FieldPlayer } from './seasonField';
import { getRank, getRankForRp, type RankId, type SeasonRank } from './tiers';

export interface LeaderboardRow {
  /** Equal RP share a place (1, 1, 3). */
  position: number;
  playerId: string;
  name: string;
  rp: number;
  netBb: number;
  hands: number;
  /** Places gained (+) or lost (−) since yesterday; null when there is nothing to compare with. */
  moved: number | null;
  rank: SeasonRank;
  isYou: boolean;
}

export interface LocalPlayerEntry {
  playerId: string;
  name: string;
  rp: number;
  netBb: number;
  hands: number;
}

/** A player is on the table from the first ranked hand on, not before. */
export const isPlaced = (local: Pick<LocalPlayerEntry, 'rp' | 'hands'>): boolean => local.hands > 0 || local.rp > 0;

/**
 * Full table with places, best first. Ranks use the place, so Meister needs Diamant RP and a top-25 place. A local
 * player without a ranked hand is not on it.
 */
export function buildSeasonLeaderboard(local: LocalPlayerEntry | null, field: readonly FieldPlayer[] = seasonFieldAt(Date.now())): LeaderboardRow[] {
  const you = local && isPlaced(local) ? local : null;
  // Nobody meets their own name a second time further down.
  const others = you ? field.filter((f) => f.name.toLowerCase() !== you.name.toLowerCase()) : field;
  const placeNow = (rp: number) => 1 + others.filter((o) => o.rp > rp).length;
  const entries = others.map((f) => ({
    playerId: f.id, name: f.name, rp: f.rp, netBb: f.netBb, hands: f.hands, isYou: false,
    moved: f.placeYesterday === null ? null : f.placeYesterday - placeNow(f.rp),
  }));
  if (you) entries.push({ playerId: you.playerId, name: you.name || 'Du', rp: Math.max(0, you.rp), netBb: you.netBb, hands: you.hands, isYou: true, moved: null });
  entries.sort((a, b) => b.rp - a.rp || Number(b.isYou) - Number(a.isYou) || b.netBb - a.netBb);
  let position = 0;
  return entries.map((e, i) => {
    if (i === 0 || entries[i - 1]!.rp !== e.rp) position = i + 1;
    return { ...e, position, rank: getRankForRp(e.rp, position) };
  });
}

/**
 * The league these RP are worth right now, null before the first ones. Meister depends on the place, so whoever shows
 * somebody's league next to their RP takes it from here.
 */
export function leagueAt(rp: number | null, now: number): RankId | null {
  if (!rp || rp <= 0) return null;
  const place = rp < getRank('meister').minRp ? null : 1 + seasonFieldAt(now).filter((p) => p.rp > rp).length;
  return getRankForRp(rp, place).id;
}

/** Position of the local player (1-based), or null when absent. */
export function localPosition(rows: readonly LeaderboardRow[]): number | null {
  return rows.find((r) => r.isYou)?.position ?? null;
}
