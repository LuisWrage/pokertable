import { KEEPSAKES } from '../challenges/keepsakes';
import { STOOL_SRC, TABLE_SRC } from '../config/assets';
import { catalog, seasonPhase, type ItemId } from '../config/catalog.config';

/**
 * Equip phase (no purchases yet). Shared by client and room server.
 *
 * A loadout is what a player wears at the table: rim of the stool, stool frame, card back, chip set, win moment, stickers, throw motif,
 * badge and title. Everybody at the table sees them; only the floor stays in the own view. The table skin is no part of
 * the seat either: it is laid under a table when its owner makes one.
 * `equipState` decides per item whether it can be worn right now:
 * - base items are always free,
 * - purchasable items with a finished asset are open during the preview phase (`PREVIEW_OPEN`),
 * - pass, season, milestone and league items are earned, never handed out for free: whoever has them in `owned` wears them. The
 *   server knows what an account has earned (shared/challenges/keepsakes.ts),
 * - items without a finished asset are "Bald".
 */

/** Preview phase: every finished purchasable item can be worn for free. Flip to false once buying exists. */
const PREVIEW_OPEN = true;

export const FRAME_IDS = [
  'frame_bamboo', 'frame_indigo_ink', 'frame_vermilion', 'frame_copper', 'frame_weekpass_gold', 'frame_snow',
] as const;
/** What the rim of the stool is made of. None = hinoki. One for each league (scripts/build-stool-rims.py). */
export const RIM_IDS = ['rim_bronze', 'rim_silber', 'rim_gold', 'rim_platin', 'rim_diamant', 'rim_meister'] as const;
export const DECK_IDS = [
  'deck_indigo_wave', 'deck_washi_minimal', 'deck_kintsugi', 'deck_kitsune', 'deck_asanoha', 'deck_yuki', 'deck_sakura',
] as const;
/** Chip sets: a glaze / inlay layer over the chips of whoever wears it, for everybody. Value colours never change. */
export const CHIP_SKIN_IDS = ['chips_pearl', 'chips_sumi_lacquer', 'chips_copper_ivory', 'chips_snow'] as const;
/** Win moments with a finished effect (the others wait for their art and stay "Bald" in the catalog). */
export const WIN_IDS = ['win_sakura_wind', 'win_ink_stroke', 'win_gold_seam'] as const;
export const BADGE_IDS = [
  'badge_origami', 'badge_tea_master', 'badge_season_01', 'badge_season_10', 'badge_season_25', 'badge_pass_07', 'badge_pass_28',
  'badge_straight_flush', 'badge_royal_flush',
] as const;
export const TITLE_IDS = ['title_quiet_shark', 'title_night_owl'] as const;
export const BACKGROUND_IDS = ['bg_kyoto_night'] as const;
/** Tables, straight from the catalog. */
export type TableSkinId = Extract<ItemId, `table_${string}`>;
export const TABLE_SKIN_IDS = catalog.filter((i) => i.category === 'table_skin').map((i) => i.id as TableSkinId);
export const DEFAULT_TABLE_SKIN: TableSkinId = 'table_kyoto_indigo';
export type FrameId = (typeof FRAME_IDS)[number];
export type RimId = (typeof RIM_IDS)[number];
export type DeckId = (typeof DECK_IDS)[number];
export type BadgeId = (typeof BADGE_IDS)[number];
export type TitleId = (typeof TITLE_IDS)[number];
export type BackgroundId = (typeof BACKGROUND_IDS)[number];
export type ChipSkinId = (typeof CHIP_SKIN_IDS)[number];
export type WinEffectId = (typeof WIN_IDS)[number];
export const RIM_SRC: Record<RimId, string> = {
  rim_bronze: '/assets/raster/stool-bronze.webp',
  rim_silber: '/assets/raster/stool-silber.webp',
  rim_gold: '/assets/raster/stool-gold.webp',
  rim_platin: '/assets/raster/stool-platin.webp',
  rim_diamant: '/assets/raster/stool-diamant.webp',
  rim_meister: '/assets/raster/stool-meister.webp',
};
/** The whole stool as somebody wears it. */
export const stoolSrc = (rim: RimId | undefined): string => (rim && RIM_SRC[rim]) || STOOL_SRC;
/** A table lying down, and the three pieces of the upright phone table. */
export interface TableArt { full: string; top: string; mid: string; bottom: string }
/** The pictures of a table skin, named after its id. All have the shape of the house table, so nothing on it moves. */
export function tableArt(skin: TableSkinId | undefined): TableArt {
  const own = skin && skin !== DEFAULT_TABLE_SKIN ? `/assets/raster/${skin.replaceAll('_', '-')}` : null;
  const piece = (name: string) => `${own ?? '/assets/raster/table'}-portrait-${name}.webp`;
  return { full: own ? `${own}.webp` : TABLE_SRC, top: piece('top'), mid: piece('mid'), bottom: piece('bottom') };
}
export const CHIP_SKIN_SRC: Record<ChipSkinId, string> = {
  chips_pearl: '/assets/chips/skin-pearl.svg',
  chips_sumi_lacquer: '/assets/chips/skin-sumi-lacquer.svg',
  chips_copper_ivory: '/assets/chips/skin-copper-ivory.svg',
  chips_snow: '/assets/chips/skin-snow.svg',
};

/** Throw motifs for the earned tomato charge. 'tomato' is the standard motif and needs nothing equipped. */
export const THROW_IDS = ['tomato', 'paper_plane', 'sakura', 'shuriken_foam', 'gold_coin', 'sushi'] as const;
export type ThrowId = (typeof THROW_IDS)[number];
export const THROW_ART: Record<ThrowId, { flight: string; impact: string }> = {
  tomato: { flight: '/assets/raster/tomato-prop.webp', impact: '/assets/raster/tomato-splat.webp' },
  paper_plane: { flight: '/assets/throws/paper_plane_flight.webp', impact: '/assets/throws/paper_plane_impact.webp' },
  sakura: { flight: '/assets/throws/sakura_flight.webp', impact: '/assets/throws/sakura_impact.webp' },
  shuriken_foam: { flight: '/assets/throws/shuriken_foam_flight.webp', impact: '/assets/throws/shuriken_foam_impact.webp' },
  gold_coin: { flight: '/assets/throws/gold_coin_flight.webp', impact: '/assets/throws/gold_coin_impact.webp' },
  sushi: { flight: '/assets/throws/sushi_flight.webp', impact: '/assets/throws/sushi_impact.webp' },
};
export const throwItemId = (t: ThrowId) => `throw_${t}` as ItemId;

export const BADGE_SRC: Record<BadgeId, string> = {
  badge_origami: '/assets/badges/origami.webp',
  badge_tea_master: '/assets/badges/tea_master.webp',
  badge_season_01: '/assets/badges/season_01.webp',
  badge_season_10: '/assets/badges/season_10.webp',
  badge_season_25: '/assets/badges/season_25.webp',
  badge_pass_07: '/assets/badges/pass_07.webp',
  badge_pass_28: '/assets/badges/pass_28.webp',
  badge_straight_flush: '/assets/badges/straight_flush.svg',
  badge_royal_flush: '/assets/badges/royal_flush.svg',
};
export const BACKGROUND_SRC: Record<BackgroundId, string> = { bg_kyoto_night: '/assets/raster/floor-kyoto-night.webp' };

/**
 * Stickers (emotes). The first eight are the original tray (free, in its order); the rest come from the catalog.
 * Sticker ids are what travels on the wire (`emoji:send`), catalog item ids decide whether one can be worn.
 */
export interface StickerDef {
  id: string;
  label: string;
  src: string;
  itemId?: ItemId;
}
const BASE_STICKERS: StickerDef[] = [
  { id: 'sweat', label: 'Schwitzen', src: '/assets/emojis/sweat.webp', itemId: 'emote_sweat' },
  { id: 'thinking', label: 'Nachdenken', src: '/assets/emojis/thinking.webp', itemId: 'emote_think' },
  { id: 'laugh', label: 'Haha', src: '/assets/emojis/laugh.webp' },
  { id: 'cool', label: 'Pokerface', src: '/assets/emojis/cool.webp' },
  { id: 'fire', label: 'Feuer', src: '/assets/emojis/fire.webp' },
  { id: 'clap', label: 'Gute Hand', src: '/assets/emojis/clap.webp' },
  { id: 'salt', label: 'Sauer', src: '/assets/emojis/salt.webp' },
  { id: 'skull', label: 'Pleite', src: '/assets/emojis/skull.webp' },
];
const CATALOG_STICKERS = ['nod', 'gg', 'tea_sip', 'fox_smirk', 'fan_hide', 'crane_clap', 'storm_cloud', 'lantern_glow', 'koi_splash', 'cat_wave'];
export const STICKERS: readonly StickerDef[] = [
  ...BASE_STICKERS,
  ...CATALOG_STICKERS.map((id) => {
    const itemId = `emote_${id}` as ItemId;
    const label = catalog.find((i) => i.id === itemId)?.nameDe ?? id;
    return { id, label, src: `/assets/emojis/${id}.webp`, itemId };
  }),
];
const stickerMap = new Map(STICKERS.map((s) => [s.id, s]));
export const stickerById = (id: string): StickerDef | undefined => stickerMap.get(id);
export const EMOTE_BAR_SIZE = 8;
/** The stickers every player has from the start. */
export const DEFAULT_EMOTE_BAR: readonly string[] = BASE_STICKERS.map((s) => s.id);

export function canUseSticker(id: string): boolean {
  const s = stickerMap.get(id);
  if (!s) return false;
  return s.itemId ? canEquip(s.itemId) : true;
}

/**
 * The eight stickers of a player's tray, in order: the chosen ones first, then the original stickers fill the free
 * places. Always exactly eight, so radial menu, phone tray and shortcuts 1-8 keep their geometry.
 */
export function emoteBar(chosen: readonly string[] | undefined): StickerDef[] {
  const ids: string[] = [];
  for (const id of chosen ?? []) if (canUseSticker(id) && !ids.includes(id) && ids.length < EMOTE_BAR_SIZE) ids.push(id);
  for (const id of DEFAULT_EMOTE_BAR) if (ids.length < EMOTE_BAR_SIZE && !ids.includes(id)) ids.push(id);
  return ids.map((id) => stickerMap.get(id)!);
}

export interface CosmeticLoadout {
  /** Rim of the stool, earned in a league. Absent = hinoki. */
  rim?: RimId;
  frame?: FrameId;
  deck?: DeckId;
  /** Up to eight sticker ids, in tray order (see emoteBar). Absent = the original tray. */
  emotes?: string[];
  /** Motif of the earned tomato throw. Absent = tomato. */
  throw?: ThrowId;
  badge?: BadgeId;
  title?: TitleId;
  /** Floor around the table, in the player's own view only (never sent to the table). */
  background?: BackgroundId;
  /** Glaze / inlay over the seat's own chips (stack and bets). The pot wears the set of whoever put in the most. */
  chips?: ChipSkinId;
  /** Short effect at the stool when this player wins a showdown or a big pot. */
  win?: WinEffectId;
  /** Table under the tables this player makes, private or public (never sent with the seat). Absent = the house table. */
  tableSkin?: TableSkinId;
}

/** Equippable items whose art is finished (frames are drawn by CSS on the stool, decks are vector backs). */
export const DECK_BACK_SRC: Record<DeckId, string> = {
  deck_indigo_wave: '/assets/cards/deck-indigo-wave.svg',
  deck_washi_minimal: '/assets/cards/deck-washi.svg',
  deck_kintsugi: '/assets/cards/deck-kintsugi.svg',
  deck_kitsune: '/assets/cards/deck-kitsune.svg',
  deck_asanoha: '/assets/cards/deck-asanoha.svg',
  deck_yuki: '/assets/cards/deck-yuki.svg',
  deck_sakura: '/assets/cards/deck-sakura.svg',
};
const READY: ReadonlySet<ItemId> = new Set<ItemId>([
  ...RIM_IDS, ...FRAME_IDS, ...DECK_IDS, ...BADGE_IDS, ...TITLE_IDS, ...BACKGROUND_IDS, ...CHIP_SKIN_IDS, ...WIN_IDS, ...TABLE_SKIN_IDS,
  ...THROW_IDS.map(throwItemId),
  ...STICKERS.flatMap((s) => (s.itemId ? [s.itemId] : [])),
]);

/** 'season': bought only while its season runs (upcoming or ended right now). */
export type EquipState = 'free' | 'preview' | 'earned' | 'season' | 'soon';

type CatalogItem = (typeof catalog)[number];
const byId = new Map<string, CatalogItem>(catalog.map((i) => [i.id, i]));

export function catalogItem(id: string): CatalogItem | undefined {
  return byId.get(id);
}

/**
 * Can this item be worn now? 'free' and 'preview' can; 'earned' (pass / season / milestone / league), 'season' (a seasonal
 * piece outside its season) and 'soon' (no art yet) cannot. Client and server ask with their own clock.
 */
export function equipState(id: string, now: number = Date.now(), owned: readonly string[] = []): EquipState {
  const item = byId.get(id);
  if (!item) return 'soon';
  // Earned only: no base and no purchase source (week pass, season, milestone, league). Rotation emotes can also be bought.
  if (!item.isFreeBase && !item.sources.includes('purchase')) return owned.includes(id) && READY.has(item.id) ? 'free' : 'earned';
  if (!READY.has(item.id) && !item.isFreeBase) return 'soon';
  if (item.isFreeBase) return 'free';
  const phase = seasonPhase(item.season, now);
  if (phase === 'upcoming' || phase === 'ended') return 'season';
  return PREVIEW_OPEN ? 'preview' : 'soon';
}

/** Every piece the bundle hands out can be shown: only then is it offered. */
export const isComplete = (items: readonly string[]): boolean => items.every((id) => byId.get(id)?.isFreeBase || (READY as ReadonlySet<string>).has(id));

export function canEquip(id: string, now?: number, owned?: readonly string[]): boolean {
  const s = equipState(id, now, owned);
  return s === 'free' || s === 'preview';
}

const isFrame = (v: unknown): v is FrameId => typeof v === 'string' && (FRAME_IDS as readonly string[]).includes(v);
const isDeck = (v: unknown): v is DeckId => typeof v === 'string' && (DECK_IDS as readonly string[]).includes(v);
const oneOf = <T extends string>(list: readonly T[]) => (v: unknown): v is T => typeof v === 'string' && (list as readonly string[]).includes(v);
const isRim = oneOf(RIM_IDS);
const isThrow = oneOf(THROW_IDS);
const isBadge = oneOf(BADGE_IDS);
const isTitle = oneOf(TITLE_IDS);
const isBackground = oneOf(BACKGROUND_IDS);
const isChipSkin = oneOf(CHIP_SKIN_IDS);
const isWin = oneOf(WIN_IDS);
const isTableSkin = oneOf(TABLE_SKIN_IDS);

/** Untrusted input -> a table skin its owner may use today, else the house table. */
export function tableSkinOrDefault(raw: unknown, owned: readonly string[] = []): TableSkinId {
  return isTableSkin(raw) && canEquip(raw, undefined, owned) ? raw : DEFAULT_TABLE_SKIN;
}

/**
 * Untrusted input -> loadout of wearable items only. Unknown, locked or wrongly typed slots are dropped silently
 * (the player simply wears the default), so a stale client never blocks a join. `owned`: earned items that may stay.
 */
export function sanitizeLoadout(raw: unknown, owned: readonly string[] = []): CosmeticLoadout {
  const canWear = (id: string) => canEquip(id, undefined, owned);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const r = raw as Record<string, unknown>;
  const out: CosmeticLoadout = {};
  if (isRim(r.rim) && canWear(r.rim)) out.rim = r.rim;
  if (isFrame(r.frame) && canWear(r.frame)) out.frame = r.frame;
  if (isDeck(r.deck) && canWear(r.deck)) out.deck = r.deck;
  if (Array.isArray(r.emotes)) {
    const ids: string[] = [];
    for (const id of r.emotes.slice(0, 32)) {
      if (typeof id === 'string' && canUseSticker(id) && !ids.includes(id) && ids.length < EMOTE_BAR_SIZE) ids.push(id);
    }
    if (ids.length) out.emotes = ids;
  }
  if (isThrow(r.throw) && r.throw !== 'tomato' && canWear(throwItemId(r.throw))) out.throw = r.throw;
  if (isBadge(r.badge) && canWear(r.badge)) out.badge = r.badge;
  if (isTitle(r.title) && canWear(r.title)) out.title = r.title;
  if (isBackground(r.background) && canWear(r.background)) out.background = r.background;
  if (isChipSkin(r.chips) && canWear(r.chips)) out.chips = r.chips;
  if (isWin(r.win) && canWear(r.win)) out.win = r.win;
  const tableSkin = tableSkinOrDefault(r.tableSkin, owned);
  if (tableSkin !== DEFAULT_TABLE_SKIN) out.tableSkin = tableSkin;
  return out;
}

export function sameLoadout(a: CosmeticLoadout, b: CosmeticLoadout): boolean {
  return JSON.stringify(sanitizeOrder(a)) === JSON.stringify(sanitizeOrder(b));
}
const KEYS = ['rim', 'frame', 'deck', 'emotes', 'throw', 'badge', 'title', 'background', 'chips', 'win', 'tableSkin'] as const;
function sanitizeOrder(l: CosmeticLoadout) {
  return KEYS.map((k) => l[k] ?? null);
}

/** What the table needs to know of a seat (the background stays in the own view, the table skin belongs to the table). */
export function tableLoadout(l: CosmeticLoadout): CosmeticLoadout {
  const { background: _bg, tableSkin: _table, ...rest } = l;
  return rest;
}

/**
 * Puts one catalog piece into its slot of `next` (stickers are collected in `stickers`). False when the piece has no
 * finished art and so no place to show (unknown id, a throw or sticker still waiting for its picture).
 */
function placePiece(next: CosmeticLoadout, stickers: string[], id: string): boolean {
  const item = catalogItem(id);
  if (!item) return false;
  switch (item.category) {
    case 'deck': if (!isDeck(id)) return false; next.deck = id; return true;
    case 'rim': if (!isRim(id)) return false; next.rim = id; return true;
    case 'frame': if (!isFrame(id)) return false; next.frame = id; return true;
    case 'badge': if (!isBadge(id)) return false; next.badge = id; return true;
    case 'title': if (!isTitle(id)) return false; next.title = id; return true;
    case 'background': if (!isBackground(id)) return false; next.background = id; return true;
    case 'chips': if (!isChipSkin(id)) return false; next.chips = id; return true;
    case 'win': if (!isWin(id)) return false; next.win = id; return true;
    case 'table_skin':
      if (!isTableSkin(id)) return false;
      if (id === DEFAULT_TABLE_SKIN) delete next.tableSkin;
      else next.tableSkin = id;
      return true;
    case 'throw': {
      const t = id.slice('throw_'.length);
      if (!isThrow(t)) return false;
      if (t === 'tomato') delete next.throw;
      else next.throw = t;
      return true;
    }
    case 'emote': {
      const sticker = STICKERS.find((s) => s.itemId === id);
      if (!sticker) return false;
      stickers.push(sticker.id);
      return true;
    }
    default: return false;
  }
}

function withStickers(l: CosmeticLoadout, next: CosmeticLoadout, stickers: string[]): CosmeticLoadout {
  if (!stickers.length) return next;
  const rest = emoteBar(l.emotes).map((s) => s.id).filter((id) => !stickers.includes(id));
  return { ...next, emotes: [...stickers, ...rest].slice(0, EMOTE_BAR_SIZE) };
}

/**
 * Wear everything of a set that can be worn right now (preview phase: no ownership yet). Set stickers move to the
 * front of the tray. `worn` counts the pieces put on, `waiting` the ones still locked or without art.
 */
export function equipBundle(l: CosmeticLoadout, itemIds: readonly string[], now?: number): { loadout: CosmeticLoadout; worn: number; waiting: number } {
  const next: CosmeticLoadout = { ...l };
  const stickers: string[] = [];
  let worn = 0;
  for (const id of itemIds) if (canEquip(id, now) && placePiece(next, stickers, id)) worn++;
  return { loadout: sanitizeLoadout(withStickers(l, next, stickers), KEEPSAKES), worn, waiting: itemIds.length - worn };
}

/**
 * Try-on for the Atelier: the look of `l` with these pieces put on, locked ones included (looking is always allowed,
 * wearing is not). Never sent anywhere. `shown` are the pieces with finished art, `missing` the ones still waiting.
 */
export function tryOnLook(l: CosmeticLoadout, itemIds: readonly string[]): { look: CosmeticLoadout; shown: string[]; missing: string[] } {
  const next: CosmeticLoadout = { ...l };
  const stickers: string[] = [];
  const shown: string[] = [];
  const missing: string[] = [];
  for (const id of itemIds) (placePiece(next, stickers, id) ? shown : missing).push(id);
  return { look: withStickers(l, next, stickers), shown, missing };
}
