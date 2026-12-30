import { BADGE_SRC, CHIP_SKIN_SRC, DECK_BACK_SRC, fineSrcSet, RIM_SRC, STICKERS, TABLE_SKIN_IDS, tableArt, THROW_ART } from '../../shared/cosmetics/loadout';
import { CARD_BACK_SOURCES, EMBLEM_SRC, STONE_SRC, STOOL_SRC } from '../../shared/config/assets';
import { cardSrc } from '../components/common/game';
import type { SuitColors } from '../cosmetics/suitColors';
import type { CardCode } from '../../shared/types/protocol';
import { CHIP_DENOMINATIONS, KYOTO_CLAY_CHIPS } from './chipBreakdown';

/** The preloaded pictures stay referenced, so the browser does not drop them again before they are dealt. */
const held: HTMLImageElement[] = [];

/**
 * Everything that moves on the cloth. Chips and chip sets: each pile that starts to move is a new picture, so the
 * sprites stay in memory. Every card that can turn up: the faces in both colourings and all backs, small vector files. A face that is only fetched when its
 * card is dealt arrives while the card is already turning over (100 to 250 ms on the live site against a turn of
 * 340 ms). Called by the lobby and by the room, because an invite link opens the room without the lobby.
 */
export function preloadTableSprites(): void {
  if (held.length > 0) return;
  const facesIn = (colors: SuitColors) => [...'SHDC'].flatMap((suit) => [...'AKQJT98765432'].map((rank) => cardSrc(`${rank}${suit}` as CardCode, colors)));
  const faces = new Set([...facesIn('classic'), ...facesIn('four')]);
  const chips = CHIP_DENOMINATIONS.map((d) => KYOTO_CLAY_CHIPS[d].webpSrc);
  for (const src of [...chips, ...Object.values(CHIP_SKIN_SRC), ...CARD_BACK_SOURCES, ...Object.values(DECK_BACK_SRC), ...faces]) {
    const img = new Image();
    img.src = src;
    held.push(img);
  }
}

/** Every table somebody may have laid under the next room, as this screen shows it: upright in pieces, else whole. */
export function preloadTables(): void {
  const upright = window.matchMedia('(orientation: portrait)').matches;
  for (const { full, top, mid, bottom } of TABLE_SKIN_IDS.map(tableArt)) {
    if (upright) for (const piece of [top, mid, bottom]) new Image().srcset = fineSrcSet(piece);
    else new Image().src = full;
  }
}

/**
 * Called in the lobby, so the table opens without flicker or pop-in: the painted pieces of the room, and everything
 * other players may wear or throw (rims, backs, badges, chip sets, stickers).
 */
export function preloadClubAssets(): void {
  const art = [
    STOOL_SRC, STONE_SRC, EMBLEM_SRC,
    ...STICKERS.map((s) => s.src),
    ...Object.values(THROW_ART).flatMap((a) => [a.flight, a.impact]),
    ...Object.values(BADGE_SRC),
    ...Object.values(RIM_SRC),
  ];
  for (const src of art) new Image().src = src;
  preloadTables();
}
