/** What stays for ever once it was reached, whatever season it is. RP are not among it. */
import { betterRank, MEISTER_TOP_N, SEASON_RANKS, type RankId } from '../competitive/tiers';
import type { ItemId } from '../config/catalog.config';
import type { RimId } from '../cosmetics/loadout';
import { fmtInt } from '../utils/format';
import { HANDBOOK, type LineId } from './handbook';
import type { SeasonProgress } from './seasonProgress';

/** Every hand from one pair to four of a kind won once. */
const GOLD_SEAM_LINES: readonly LineId[] = HANDBOOK.slice(0, HANDBOOK.findIndex((l) => l.id === 'quads') + 1).map((l) => l.id);

/** The rim that belongs to a league. */
export const rimOf = (league: RankId): RimId => `rim_${league}`;

/** Every item there is to earn for ever. A stored look may name them; the table asks the account before anybody sees them. */
export const KEEPSAKES: readonly ItemId[] = [
  'win_gold_seam', 'badge_straight_flush', 'badge_royal_flush', ...SEASON_RANKS.map((r) => rimOf(r.id)),
];
/** How to get them, as the Atelier says it. */
export const KEEPSAKE_TASK: Partial<Record<ItemId, string>> = {
  win_gold_seam: 'Gewinne einmal mit jeder Hand vom Paar bis zum Vierling, dann gehört sie dir.',
  badge_straight_flush: 'Gewinne einmal mit einem Straight Flush, dann gehört es dir.',
  badge_royal_flush: 'Gewinne einmal mit einem Royal Flush, dann gehört es dir.',
  ...Object.fromEntries(SEASON_RANKS.map((r) => [rimOf(r.id), leagueTask(r.id, r.name, r.minRp)])),
};
/** The same in two words, for the shelf. */
export const LEAGUE_GOAL: Partial<Record<ItemId, string>> = Object.fromEntries(
  SEASON_RANKS.map((r) => [rimOf(r.id), r.id === 'bronze' ? 'Ab dem ersten RP' : r.id === 'meister' ? `Top ${MEISTER_TOP_N}` : `Ab ${fmtInt(r.minRp)} RP`]),
);

function leagueTask(id: RankId, name: string, minRp: number): string {
  if (id === 'bronze') return 'Hol dir mit deinem Konto die ersten Ranking Points, dann gehört er dir.';
  if (id === 'meister') return `Komm mit ${fmtInt(minRp)} RP unter die besten ${MEISTER_TOP_N} der Saison, dann gehört er dir für immer.`;
  return `Erreiche ${name} mit ${fmtInt(minRp)} RP, dann gehört er dir für immer, auch wenn du wieder absteigst.`;
}

/** Items an account has earned with the wins and the leagues of all its seasons. A league brings those below it too. */
export function keepsakesOf(seasons: ReadonlyArray<Pick<SeasonProgress, 'lines' | 'league'>>): ItemId[] {
  const won = (id: LineId) => seasons.some(({ lines }) => (lines[id] ?? 0) > 0);
  const best = seasons.reduce<RankId | null>((league, s) => betterRank(league, s.league), null);
  return [
    ...(GOLD_SEAM_LINES.every(won) ? ['win_gold_seam'] as const : []),
    ...(won('straightFlush') ? ['badge_straight_flush'] as const : []),
    ...(won('royalFlush') ? ['badge_royal_flush'] as const : []),
    ...SEASON_RANKS.slice(0, SEASON_RANKS.findIndex((r) => r.id === best) + 1).map((r) => rimOf(r.id)),
  ];
}
