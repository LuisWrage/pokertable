import { catalog, type ItemId } from '../config/catalog.config';

/**
 * Equip phase (no purchases yet). Shared by client and room server.
 *
 * A loadout is what a player wears at the table: a stool frame and a card back. Everybody at the table sees both.
 * Ownership does not exist yet; instead `equipState` decides per item whether it can be worn right now:
 * - base items are always free,
 * - purchasable items with a finished asset are open during the preview phase (`PREVIEW_OPEN`),
 * - pass, season and milestone items stay locked (they will be earned, never handed out for free),
 * - items without a finished asset are "Bald".
 * When entitlements arrive, only `equipState` needs an `owned` set; the wire format stays the same.
 */

/** Preview phase: every finished purchasable item can be worn for free. Flip to false once buying exists. */
export const PREVIEW_OPEN = true;

export const FRAME_IDS = ['frame_bamboo', 'frame_indigo_ink', 'frame_weekpass_gold'] as const;
export const DECK_IDS = ['deck_indigo_wave', 'deck_washi_minimal', 'deck_kintsugi'] as const;
export type FrameId = (typeof FRAME_IDS)[number];
export type DeckId = (typeof DECK_IDS)[number];

export interface CosmeticLoadout {
  frame?: FrameId;
  deck?: DeckId;
}

/** Equippable items whose art is finished (frames are drawn by CSS on the stool, decks are vector backs). */
export const DECK_BACK_SRC: Record<DeckId, string> = {
  deck_indigo_wave: '/assets/cards/deck-indigo-wave.svg',
  deck_washi_minimal: '/assets/cards/deck-washi.svg',
  deck_kintsugi: '/assets/cards/deck-kintsugi.svg',
};
const READY: ReadonlySet<ItemId> = new Set<ItemId>([...FRAME_IDS, ...DECK_IDS]);

export type EquipState = 'free' | 'preview' | 'earned' | 'soon';

type CatalogItem = (typeof catalog)[number];
const byId = new Map<string, CatalogItem>(catalog.map((i) => [i.id, i]));

export function catalogItem(id: string): CatalogItem | undefined {
  return byId.get(id);
}

/**
 * Can this item be worn now? 'free' and 'preview' can; 'earned' (pass / season / milestone) and 'soon' (no art yet)
 * cannot.
 */
export function equipState(id: string): EquipState {
  const item = byId.get(id);
  if (!item) return 'soon';
  // Earned only: no base and no purchase source (week pass, season, milestone). Rotation emotes can also be bought.
  if (!item.isFreeBase && !item.sources.includes('purchase')) return 'earned';
  if (!READY.has(item.id) && !item.isFreeBase) return 'soon';
  if (item.isFreeBase) return 'free';
  return PREVIEW_OPEN ? 'preview' : 'soon';
}

export function canEquip(id: string): boolean {
  const s = equipState(id);
  return s === 'free' || s === 'preview';
}

const isFrame = (v: unknown): v is FrameId => typeof v === 'string' && (FRAME_IDS as readonly string[]).includes(v);
const isDeck = (v: unknown): v is DeckId => typeof v === 'string' && (DECK_IDS as readonly string[]).includes(v);

/**
 * Untrusted input -> loadout of wearable items only. Unknown, locked or wrongly typed slots are dropped silently
 * (the player simply wears the default), so a stale client never blocks a join.
 */
export function sanitizeLoadout(raw: unknown): CosmeticLoadout {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const r = raw as Record<string, unknown>;
  const out: CosmeticLoadout = {};
  if (isFrame(r.frame) && canEquip(r.frame)) out.frame = r.frame;
  if (isDeck(r.deck) && canEquip(r.deck)) out.deck = r.deck;
  return out;
}

export function sameLoadout(a: CosmeticLoadout, b: CosmeticLoadout): boolean {
  return a.frame === b.frame && a.deck === b.deck;
}
