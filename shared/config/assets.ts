/**
 * Single source of truth for the card back. Every face-down card in the app (opponent hole cards, hero hole cards
 * and the 3D fold turn, muck pile, rabbit-hunt board cards, ledger "Nicht gezeigt", lobby preview) renders this
 * vector back: one ivory frame + one centre diamond, crisp at 22px and at 120px (viewBox 140 x 196 = card ratio 5:7).
 * Drawn by scripts/build-cards.py.
 */
export const CARD_BACK_SRC = '/assets/cards/card-back.svg';
/** Competitive tables: the same back with a filled ivory diamond and no red square. */
const CARD_BACK_COMPETITIVE_SRC = '/assets/cards/card-back-competitive.svg';

export const CARD_BACK_SOURCES = [CARD_BACK_SRC, CARD_BACK_COMPETITIVE_SRC] as const;

/** The painted pieces of the room, shared by the table, the lobby and the Atelier (scripts/build-materials.py). */
export const TABLE_SRC = '/assets/raster/table-topdown.webp';
export const STOOL_SRC = '/assets/raster/stool-topdown.webp';
export const STONE_SRC = '/assets/raster/floor-petrol.webp';
export const EMBLEM_SRC = '/assets/raster/club-emblem.webp';

export function cardBackSrc(competitive: boolean): string {
  return competitive ? CARD_BACK_COMPETITIVE_SRC : CARD_BACK_SRC;
}
