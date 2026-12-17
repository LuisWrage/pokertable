import { CARD_BACK_SRC } from '../config/assets';

/**
 * Cosmetic shop catalogue (Phase-1 showcase). Every item is `coming_soon`: prices are shown, nothing can be bought
 * yet. A later purchase / equip flow only has to read `status`, `coinPrice` and `previewKey` from here.
 */

export type ShopCategory = 'card_back' | 'table_finish' | 'chips' | 'stickers';
export type ShopItemStatus = 'coming_soon' | 'available' | 'owned';
/** Which showcase staging an item gets. Every staging is built from real game assets in `public/assets/**`. */
export type ShopPreviewKey = 'kintsugi-back' | 'kuro-table' | 'ivory-copper-chips' | 'sumi-stickers';

export interface ShopItem {
  id: string;
  category: ShopCategory;
  name: string;
  subtitle: string;
  coinPrice: number;
  rarityAccent: string;
  previewKey: ShopPreviewKey;
  /** The rendered game assets the showcase is staged from (public paths). */
  previewAssets: readonly string[];
  status: ShopItemStatus;
}

export const SHOP_CATEGORY_LABEL: Record<ShopCategory, string> = {
  card_back: 'Kartenrücken',
  table_finish: 'Tisch-Finish',
  chips: 'Keramik-Chips',
  stickers: 'Sumi-Sticker',
};

export const SHOP_CATALOG: readonly ShopItem[] = [
  {
    id: 'cardback-kintsugi',
    category: 'card_back',
    name: 'Kintsugi',
    subtitle: 'Indigo-Rücken mit goldener Bruchnaht',
    coinPrice: 450,
    rarityAccent: '#D9BA78',
    previewKey: 'kintsugi-back',
    previewAssets: [CARD_BACK_SRC],
    status: 'coming_soon',
  },
  {
    id: 'table-kuro-lack',
    category: 'table_finish',
    name: 'Kuro & Lack',
    subtitle: 'Ebenholz-Rahmen, weinrotes Leinen',
    coinPrice: 900,
    rarityAccent: '#A8483B',
    previewKey: 'kuro-table',
    previewAssets: ['/assets/raster/table-topdown.webp'],
    status: 'coming_soon',
  },
  {
    id: 'chips-elfenbein',
    category: 'chips',
    name: 'Elfenbein',
    subtitle: 'Drei Werte in Elfenbein und Kupfer',
    coinPrice: 600,
    rarityAccent: '#C08A5B',
    previewKey: 'ivory-copper-chips',
    previewAssets: ['/assets/chips/clay-1.webp', '/assets/chips/clay-5.webp', '/assets/chips/clay-1000.webp'],
    status: 'coming_soon',
  },
  {
    id: 'stickers-paket-2',
    category: 'stickers',
    name: 'Paket II',
    subtitle: 'Neue Tusch-Sticker für den Tisch',
    coinPrice: 350,
    rarityAccent: '#9AA3B2',
    previewKey: 'sumi-stickers',
    previewAssets: ['/assets/emojis/cool.webp', '/assets/emojis/fire.webp'],
    status: 'coming_soon',
  },
];

export function getShopItem(id: string): ShopItem | undefined {
  return SHOP_CATALOG.find((i) => i.id === id);
}
