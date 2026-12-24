/** Draft v2, inert until the server catalog is enabled. Money always uses EUR cents. */
type Category = 'emote' | 'throw' | 'deck' | 'frame' | 'background' | 'badge' | 'title' | 'chips' | 'win' | 'rim' | 'table_skin';
type Source = 'base' | 'purchase' | 'daily' | 'pass' | 'season' | 'milestone' | 'league';
type Rarity = 'standard' | 'fine' | 'special';
const base = ['base'] as const;
const paid = ['purchase'] as const;
const rotation = ['purchase', 'daily', 'pass'] as const;
const pass = ['pass'] as const;
const earnedInSeason = ['season'] as const;
const milestone = ['milestone'] as const;
/** Reached in the ranking, kept for ever (shared/challenges/keepsakes.ts). */
const league = ['league'] as const;

/**
 * Seasons (UTC, end exclusive). A purchasable item tagged with a season can only be worn or bought while its season
 * runs; it comes back one year later (no hard scarcity). Season-earned items are unlocked by playing in that season.
 */
export const seasons = [
  { id: 'winter_2027', nameDe: 'Winter in Kyoto', startsAt: '2027-01-01T00:00:00Z', endsAt: '2027-04-01T00:00:00Z' },
  { id: 'sakura_2027', nameDe: 'Sakura', startsAt: '2027-04-01T00:00:00Z', endsAt: '2027-07-01T00:00:00Z' },
] as const;
export type SeasonId = (typeof seasons)[number]['id'];

function item<const Id extends string>(
  id: Id, category: Category, nameDe: string, priceCents: number | null,
  sources: readonly Source[], rarity: Rarity = 'standard', season: SeasonId | null = null,
) {
  return {
    id, category, nameDe, rarity, priceCents, currency: 'EUR', sources, season,
    isFreeBase: sources.includes('base'), weekPassIncluded: sources.includes('pass'),
    dailyEligible: sources.includes('daily'), previewKey: id === 'deck_kintsugi' ? 'kintsugi-back' : null,
    assetStatus: id === 'deck_kintsugi' ? 'preview' : 'pending', status: 'draft',
  } as const;
}

export const catalog = [
  item('emote_nod', 'emote', 'Nicken', 0, base),
  item('emote_gg', 'emote', 'GG · Verbeugung', 0, base),
  item('emote_sweat', 'emote', 'Schweißtropfen', 0, base),
  item('emote_think', 'emote', 'Nachdenken', 0, base),
  item('emote_tea_sip', 'emote', 'Matcha-Schluck', 30, rotation),
  item('emote_fox_smirk', 'emote', 'Kitsune-Grinsen', 30, rotation),
  item('emote_fan_hide', 'emote', 'Fächer vors Gesicht', 30, rotation),
  item('emote_crane_clap', 'emote', 'Kranich-Applaus', 30, rotation),
  item('emote_storm_cloud', 'emote', 'Bad-Beat-Gewitter', 30, rotation),
  item('emote_lantern_glow', 'emote', 'All-In-Fokus', 30, rotation),
  item('emote_koi_splash', 'emote', 'Großer Pot', 30, rotation),
  item('emote_cat_wave', 'emote', 'Maneki-Neko winkt', 30, rotation),
  item('throw_paper_plane', 'throw', 'Origami-Flieger', 0, base),
  // The tomato is the house throw everybody starts with (luis, 2026-12-21: stays free).
  item('throw_tomato', 'throw', 'Washi-Tomate', 0, base),
  item('throw_sakura', 'throw', 'Kirschblüten', 49, paid),
  item('throw_shuriken_foam', 'throw', 'Origami-Stern', 49, paid),
  item('throw_gold_coin', 'throw', 'Koban-Münze', null, pass, 'special'),
  item('throw_sushi', 'throw', 'Sushi', null, pass, 'special'),
  item('deck_indigo_wave', 'deck', 'Indigo-Welle', 99, paid, 'fine'),
  item('deck_kintsugi', 'deck', 'Kintsugi', 149, paid, 'special'),
  item('deck_washi_minimal', 'deck', 'Washi', 99, paid, 'fine'),
  item('frame_bamboo', 'frame', 'Bambus', 79, paid, 'fine'),
  item('frame_indigo_ink', 'frame', 'Indigo-Tinte', 99, paid, 'fine'),
  item('frame_weekpass_gold', 'frame', 'Goldring', null, pass, 'special'),
  item('bg_kyoto_night', 'background', 'Kyoto bei Nacht', 129, paid, 'special'),
  item('badge_origami', 'badge', 'Origami', 49, paid),
  item('badge_tea_master', 'badge', 'Teemeister', 49, paid),
  item('title_quiet_shark', 'title', 'Quiet Shark', 49, paid),
  item('title_night_owl', 'title', 'Night Owl', 49, paid),
  item('badge_season_01', 'badge', 'Saison · Top 1 %', null, earnedInSeason, 'special'),
  item('badge_season_10', 'badge', 'Saison · Top 10 %', null, earnedInSeason, 'special'),
  item('badge_season_25', 'badge', 'Saison · Top 25 %', null, earnedInSeason, 'special'),
  item('badge_pass_07', 'badge', 'Sieben Tage', null, milestone, 'fine'),
  item('badge_pass_28', 'badge', 'Vier Wochen', null, milestone, 'special'),
  item('badge_straight_flush', 'badge', 'Straight Flush', null, milestone, 'special'),
  item('badge_royal_flush', 'badge', 'Royal Flush', null, milestone, 'special'),
  // ---- v2 (2026-12-21, "Kosmetik-Sortiment: Erweiterung") ----
  item('deck_kitsune', 'deck', 'Kitsune', 99, paid, 'fine'),
  item('deck_asanoha', 'deck', 'Asanoha', 99, paid, 'fine'),
  item('deck_yuki', 'deck', 'Yuki', 99, paid, 'special', 'winter_2027'),
  item('deck_sakura', 'deck', 'Sakura', 99, paid, 'fine', 'sakura_2027'),
  item('frame_vermilion', 'frame', 'Zinnober', 99, paid, 'fine'),
  item('frame_copper', 'frame', 'Kupfer', 99, paid, 'fine'),
  item('frame_snow', 'frame', 'Schnee', null, earnedInSeason, 'special', 'winter_2027'),
  item('chips_pearl', 'chips', 'Perlmutt-Inlay', 129, paid, 'fine'),
  item('chips_sumi_lacquer', 'chips', 'Sumi-Lack', 129, paid, 'fine'),
  item('chips_copper_ivory', 'chips', 'Kupfer und Elfenbein', 129, paid, 'fine'),
  item('chips_snow', 'chips', 'Schnee-Glasur', null, earnedInSeason, 'special', 'winter_2027'),
  item('win_sakura_wind', 'win', 'Kirschblüten-Wind', 99, paid, 'fine'),
  item('win_ink_stroke', 'win', 'Tusche-Strich', 99, paid, 'fine'),
  item('win_lantern_glow', 'win', 'Laternen-Glimmen', 99, paid, 'fine'),
  item('win_fox_fire', 'win', 'Fuchsfeuer', 99, paid, 'special'),
  item('win_crane_flight', 'win', 'Kranich-Flug', null, pass, 'special'),
  item('win_gold_seam', 'win', 'Goldnaht', null, milestone, 'special'),
  item('throw_onigiri', 'throw', 'Onigiri', 49, paid),
  item('throw_kamifusen', 'throw', 'Kamifusen', 49, paid),
  item('throw_snowball', 'throw', 'Schneeball', null, earnedInSeason, 'standard', 'winter_2027'),
  item('emote_tea_bowl', 'emote', 'Dampfende Teeschale', 30, paid),
  item('emote_bow_deep', 'emote', 'Tiefe Verbeugung', 30, paid),
  item('emote_wagashi', 'emote', 'Wagashi', 30, paid),
  item('emote_gong', 'emote', 'Kleiner Gong', 30, paid),
  item('emote_snow_daruma', 'emote', 'Schnee-Daruma', null, earnedInSeason, 'standard', 'winter_2027'),
  item('bg_tatami', 'background', 'Tatami im Teehaus', 129, paid, 'fine'),
  item('bg_bamboo_moon', 'background', 'Bambuswald im Mondlicht', 129, paid, 'special'),
  item('bg_snow_garden', 'background', 'Schneegarten', 129, paid, 'special', 'winter_2027'),
  // ---- The rim of the stool, one for each league (luis, 2026-12-24) ----
  item('rim_bronze', 'rim', 'Bronze', null, league),
  item('rim_silber', 'rim', 'Silber', null, league),
  item('rim_gold', 'rim', 'Gold', null, league, 'fine'),
  item('rim_platin', 'rim', 'Platin', null, league, 'fine'),
  item('rim_diamant', 'rim', 'Diamant', null, league, 'special'),
  item('rim_meister', 'rim', 'Meister', null, league, 'special'),
  // ---- The table itself, seen by everybody at a table its owner makes, private or public (luis, 2026-12-24). One line here plus
  // its pictures (scripts/build-table-skins.py) make a new one: everything else reads this list. ----
  item('table_kyoto_indigo', 'table_skin', 'Indigo', 0, base),
  item('table_heritage_green', 'table_skin', 'Heritage Grün', 199, paid, 'fine'),
] as const;
export type ItemId = (typeof catalog)[number]['id'];
export type CatalogItem = (typeof catalog)[number];

/**
 * Smallest price sold on its own (luis, 2026-12-21: option A). Stripe takes EUR charges from 0,50 € only; cheaper
 * pieces (0,30 € / 0,49 €) are sold inside a set, a pack or the week pass, never alone.
 */
export const SINGLE_SALE_MIN_CENTS = 99;

/**
 * Packs and sets. A pack is a themed group of small pieces (sticker packs); a set bundles items and packs of one
 * theme 30 to 40 % below their single value. Whoever owns parts already pays only the rest (see bundleRestCents).
 */
export interface Bundle {
  id: string;
  kind: 'pack' | 'set';
  nameDe: string;
  priceCents: number;
  /** Catalog item ids, or (sets only) pack ids. */
  entries: readonly string[];
  /** A season set is sold and worn only while its season runs (like a season item). */
  season?: SeasonId;
}
export const bundles = [
  {
    id: 'pack_teahouse', kind: 'pack', nameDe: 'Sticker-Paket Teehaus', priceCents: 99,
    entries: ['emote_tea_bowl', 'emote_bow_deep', 'emote_wagashi', 'emote_gong'],
  },
  {
    id: 'set_teahouse', kind: 'set', nameDe: 'Teehaus', priceCents: 249,
    entries: ['emote_tea_sip', 'badge_tea_master', 'deck_washi_minimal', 'frame_bamboo', 'throw_onigiri', 'pack_teahouse'],
  },
  {
    id: 'set_night_market', kind: 'set', nameDe: 'Nachtmarkt', priceCents: 299,
    entries: ['emote_lantern_glow', 'emote_koi_splash', 'bg_kyoto_night', 'frame_indigo_ink', 'title_night_owl', 'win_lantern_glow'],
  },
  {
    id: 'set_kitsune', kind: 'set', nameDe: 'Kitsune', priceCents: 249,
    entries: ['emote_fox_smirk', 'emote_fan_hide', 'deck_kitsune', 'frame_vermilion', 'win_fox_fire'],
  },
  // luis, 2026-12-21 (card): the small pieces without a home go into an Origami set now and a Sakura set in season 2.
  {
    id: 'set_origami', kind: 'set', nameDe: 'Origami', priceCents: 149,
    entries: ['throw_shuriken_foam', 'throw_kamifusen', 'badge_origami', 'title_quiet_shark', 'emote_crane_clap'],
  },
  {
    id: 'set_sakura', kind: 'set', nameDe: 'Sakura', priceCents: 149, season: 'sakura_2027',
    entries: ['throw_sakura', 'win_sakura_wind', 'deck_sakura'],
  },
] as const satisfies readonly Bundle[];

const itemById = new Map<string, CatalogItem>(catalog.map(i => [i.id, i]));
const bundleById = new Map<string, Bundle>(bundles.map(b => [b.id, b]));

/** Every catalog item a bundle hands out (packs inside a set are opened). */
export function bundleItems(id: string): string[] {
  const b = bundleById.get(id);
  if (!b) return [];
  return b.entries.flatMap(e => (bundleById.has(e) ? bundleItems(e) : [e]));
}

/** What the entries cost one by one (a pack counts with its own price). */
export function bundleValueCents(id: string): number {
  const b = bundleById.get(id);
  if (!b) return 0;
  return b.entries.reduce((sum, e) => sum + (bundleById.get(e)?.priceCents ?? itemById.get(e)?.priceCents ?? 0), 0);
}

/**
 * Price for someone who owns some parts already: the set price scaled to the value still missing, never below the
 * smallest single sale. 0 = everything is owned (nothing to sell).
 */
export function bundleRestCents(id: string, owned: ReadonlySet<string>): number {
  const b = bundleById.get(id);
  if (!b) return 0;
  const missingValue = b.entries.reduce((sum, e) => {
    const pack = bundleById.get(e);
    if (pack) {
      const parts = bundleItems(e);
      const missing = parts.filter(p => !owned.has(p)).length;
      return sum + Math.round((pack.priceCents * missing) / Math.max(1, parts.length));
    }
    return owned.has(e) ? sum : sum + (itemById.get(e)?.priceCents ?? 0);
  }, 0);
  if (missingValue === 0) return 0;
  const scaled = Math.round((b.priceCents * missingValue) / bundleValueCents(id));
  return Math.min(b.priceCents, Math.max(SINGLE_SALE_MIN_CENTS, scaled));
}

/** Where a bundle's season stands (none = sold all year). */
export function bundlePhase(id: string, now: number = Date.now()): ReturnType<typeof seasonPhase> {
  return seasonPhase((bundleById.get(id)?.season ?? null) as SeasonId | null, now);
}

/** Sets and packs an item belongs to. */
export function bundlesOf(itemId: string): Bundle[] {
  return bundles.filter(b => bundleItems(b.id).includes(itemId));
}

/** Purchasable pieces below the single-sale minimum that neither a bundle nor the week pass carries yet. */
export function smallItemsWithoutHome(items: readonly CatalogItem[] = catalog): string[] {
  return items
    .filter(i => i.priceCents !== null && i.priceCents > 0 && i.priceCents < SINGLE_SALE_MIN_CENTS)
    .filter(i => !i.weekPassIncluded && bundlesOf(i.id).length === 0)
    .map(i => i.id);
}

export const products = [
  ...catalog.flatMap(i => i.priceCents !== null && i.priceCents >= SINGLE_SALE_MIN_CENTS
    ? [{ sku: 'permanent_' + i.id, itemId: i.id as string, priceCents: i.priceCents, currency: i.currency }] : []),
  ...bundles.map(b => ({ sku: 'bundle_' + b.id, itemId: b.id as string, priceCents: b.priceCents, currency: 'EUR' as const })),
];
export const weekPass = {
  sku: 'week_pass_v1', currency: 'EUR', priceCents: 99, durationHours: 168, autoRenew: false,
  claimIntervalHours: 24, tokensPerClaim: 1, // proposed, cosmetic only
  dailyThrows: ['throw_gold_coin', 'throw_sushi'],
  milestonesByClaimCount: { 7: 'badge_pass_07', 28: 'badge_pass_28' },
  /** One win moment or throw to try each week (rotates in order). */
  weeklyMotifs: ['win_crane_flight'],
} as const satisfies {
  dailyThrows: readonly ItemId[]; milestonesByClaimCount: Record<number, ItemId>; weeklyMotifs: readonly ItemId[];
} & Record<string, unknown>;
/** Season-earned items: ranked (competitive) hands played in that season. */
export const seasonRewards = {
  winter_2027: { emote_snow_daruma: 20, frame_snow: 50, throw_snowball: 100, chips_snow: 200 },
} as const satisfies Partial<Record<SeasonId, Partial<Record<ItemId, number>>>>;
export const daily = { timeZone: 'UTC', slots: 3, eligible: catalog.filter(i => i.dailyEligible).map(i => i.id) } as const;
export const loadout = { min: 6, max: 8, fallback: 'emote_nod' as const };

/** Where a season stands at `now`: none (untagged), upcoming, active or ended. */
export function seasonPhase(season: SeasonId | null, now: number = Date.now()): 'none' | 'upcoming' | 'active' | 'ended' {
  if (!season) return 'none';
  const s = seasons.find(x => x.id === season);
  if (!s) return 'none';
  if (now < Date.parse(s.startsAt)) return 'upcoming';
  return now < Date.parse(s.endsAt) ? 'active' : 'ended';
}

export function validateCatalog(items: readonly CatalogItem[] = catalog) {
  const ids = new Set<string>(items.map(i => i.id));
  if (items.length !== ids.size) throw Error('Duplicate item ID');
  const seasonIds = new Set<string>(seasons.map(s => s.id));
  for (const i of items) {
    const p = i.priceCents;
    if (!i.id || !i.sources.length || (p !== null && (!Number.isSafeInteger(p) || p < 0))
      || (p === 0) !== i.isFreeBase || (p !== null && p > 0) !== i.sources.includes('purchase')
      || (i.dailyEligible && (i.category !== 'emote' || !i.weekPassIncluded || !p))
      || (i.sources.some(x => x === 'season' || x === 'milestone' || x === 'league') && p !== null)
      || (i.season !== null && !seasonIds.has(i.season))) throw Error('Invalid item ' + i.id);
  }
  if (items.filter(i => i.dailyEligible).length < daily.slots) throw Error('Daily pool too small');
  const refs: string[] = [
    loadout.fallback, ...weekPass.dailyThrows, ...Object.values(weekPass.milestonesByClaimCount), ...weekPass.weeklyMotifs,
    ...Object.values(seasonRewards).flatMap(r => Object.keys(r)),
  ];
  for (const ref of refs) if (!ids.has(ref)) throw Error('Missing item ' + ref);
  validateBundles(items);
}

export function validateBundles(items: readonly CatalogItem[] = catalog, list: readonly Bundle[] = bundles) {
  const byId = new Map<string, CatalogItem>(items.map(i => [i.id, i]));
  const bundleIds = new Set(list.map(b => b.id));
  if (bundleIds.size !== list.length) throw Error('Duplicate bundle ID');
  const seasonIds = new Set<string>(seasons.map(s => s.id));
  for (const b of list) {
    if (!Number.isSafeInteger(b.priceCents) || b.priceCents < SINGLE_SALE_MIN_CENTS) throw Error('Bundle below minimum ' + b.id);
    if (b.season !== undefined && !seasonIds.has(b.season)) throw Error('Invalid bundle season ' + b.id);
    if (new Set(b.entries).size !== b.entries.length || !b.entries.length) throw Error('Invalid bundle ' + b.id);
    let value = 0;
    for (const e of b.entries) {
      const pack = list.find(x => x.id === e);
      if (pack) {
        if (b.kind !== 'set' || pack.kind !== 'pack') throw Error('Invalid bundle ' + b.id);
        value += pack.priceCents;
        continue;
      }
      const i = byId.get(e);
      if (!i || !i.sources.includes('purchase') || i.priceCents === null) throw Error('Invalid bundle entry ' + e);
      // A season piece is only sold in its own season, so only a set of that season may carry it.
      if (i.season !== null && i.season !== b.season) throw Error('Season entry outside its season set ' + e);
      value += i.priceCents;
    }
    if (b.priceCents >= value) throw Error('Bundle not cheaper ' + b.id);
  }
}
