/** What stays for ever once it was reached, whatever season it is. RP are not among it. */
import type { ItemId } from '../config/catalog.config';
import { HANDBOOK, type LineId } from './handbook';

/** Every hand from one pair to four of a kind won once. */
const GOLD_SEAM_LINES: readonly LineId[] = HANDBOOK.slice(0, HANDBOOK.findIndex((l) => l.id === 'quads') + 1).map((l) => l.id);

/** Every item there is to earn for ever. A stored look may name them; the table asks the account before anybody sees them. */
export const KEEPSAKES: readonly ItemId[] = ['win_gold_seam', 'badge_straight_flush', 'badge_royal_flush'];
/** How to get them, as the Atelier says it. */
export const KEEPSAKE_TASK: Partial<Record<ItemId, string>> = {
  win_gold_seam: 'Gewinne einmal mit jeder Hand vom Paar bis zum Vierling, dann gehört sie dir.',
  badge_straight_flush: 'Gewinne einmal mit einem Straight Flush, dann gehört es dir.',
  badge_royal_flush: 'Gewinne einmal mit einem Royal Flush, dann gehört es dir.',
};

/** Items an account has earned with the wins of all its seasons. */
export function keepsakesOf(seasons: ReadonlyArray<Partial<Record<LineId, number>>>): ItemId[] {
  const won = (id: LineId) => seasons.some((wins) => (wins[id] ?? 0) > 0);
  return [
    ...(GOLD_SEAM_LINES.every(won) ? ['win_gold_seam'] as const : []),
    ...(won('straightFlush') ? ['badge_straight_flush'] as const : []),
    ...(won('royalFlush') ? ['badge_royal_flush'] as const : []),
  ];
}
