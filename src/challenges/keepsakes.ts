/** What stays for ever once it was reached, whatever season it is. RP are not among it. */
import { HANDBOOK, type LineId } from './handbook';

/** Every hand from one pair to four of a kind won once. */
const GOLD_SEAM_LINES: readonly LineId[] = HANDBOOK.slice(0, HANDBOOK.findIndex((l) => l.id === 'quads') + 1).map((l) => l.id);

/** Items an account has earned with the wins of all its seasons. */
export function keepsakesOf(seasons: ReadonlyArray<Partial<Record<LineId, number>>>): string[] {
  const won = (id: LineId) => seasons.some((wins) => (wins[id] ?? 0) > 0);
  return GOLD_SEAM_LINES.every(won) ? ['win_gold_seam'] : [];
}
