import { useState } from 'react';
import { DEFAULT_TABLE_SKIN, tableArt, type TableArt, type TableSkinId } from '../../shared/cosmetics/loadout';

/** The pictures of a table skin. If one of them does not load, the whole table is the house table, without a word. */
export function useTableArt(skin: TableSkinId | undefined): { art: TableArt; onError: () => void } {
  const [broken, setBroken] = useState<TableSkinId | null>(null);
  const wanted = skin ?? DEFAULT_TABLE_SKIN;
  return { art: tableArt(broken === wanted ? undefined : wanted), onError: () => setBroken(wanted) };
}
