/**
 * Single source of truth for the card back. Every face-down card in the app (opponent hole cards, hero hole cards
 * and the 3D fold turn, muck pile, rabbit-hunt board cards, ledger "Nicht gezeigt", lobby preview) renders this
 * vector back: one hinoki frame + one centre diamond, crisp at 22px and at 120px (viewBox 140 x 196 = card ratio 5:7).
 */
export const CARD_BACK_SRC = '/assets/cards/card-back.svg';
/** Competitive tables: the same back in deep aizome indigo (filled diamond, no vermilion seal). */
export const CARD_BACK_COMPETITIVE_SRC = '/assets/cards/card-back-competitive.svg';

export const CARD_BACK_SOURCES = [CARD_BACK_SRC, CARD_BACK_COMPETITIVE_SRC] as const;

/** The painted pieces of the room, shared by the table, the lobby and the Atelier. */
export const TABLE_SRC = '/assets/raster/table-topdown.webp';
export const STOOL_SRC = '/assets/raster/stool-topdown.webp';
export const STONE_SRC = '/assets/raster/floor-stone.webp';
/** Tables the camera passes on the ride to the next table (scripts/build-passing-tables.mjs). */
export const PASSING_TABLE_SRC = '/assets/raster/passing-table.webp';
export const PASSING_TABLE_PORTRAIT_SRC = '/assets/raster/passing-table-portrait.webp';
export const EMBLEM_SRC = '/assets/raster/club-emblem.webp';

export function cardBackSrc(competitive: boolean): string {
  return competitive ? CARD_BACK_COMPETITIVE_SRC : CARD_BACK_SRC;
}
