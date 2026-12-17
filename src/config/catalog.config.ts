/** Draft v1, inert until the server catalog is enabled. Money always uses EUR cents. */
type Category = 'emote' | 'throw' | 'deck' | 'frame' | 'background' | 'badge' | 'title';
type Source = 'base' | 'purchase' | 'daily' | 'pass' | 'season' | 'milestone';
type Rarity = 'standard' | 'fine' | 'special';
const base = ['base'] as const;
const paid = ['purchase'] as const;
const rotation = ['purchase', 'daily', 'pass'] as const;
const pass = ['pass'] as const;

function item<const Id extends string>(
  id: Id, category: Category, nameDe: string, priceCents: number | null,
  sources: readonly Source[], rarity: Rarity = 'standard',
) {
  return {
    id, category, nameDe, rarity, priceCents, currency: 'EUR', sources,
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
  item('emote_lantern_glow', 'emote', 'All-in-Fokus', 30, rotation),
  item('emote_koi_splash', 'emote', 'Großer Pot', 30, rotation),
  item('emote_cat_wave', 'emote', 'Maneki-Neko winkt', 30, rotation),
  item('throw_paper_plane', 'throw', 'Origami-Flieger', 0, base),
  item('throw_tomato', 'throw', 'Washi-Tomate', 49, paid),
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
  item('badge_season_01', 'badge', 'Saison · Top 1 %', null, ['season'], 'special'),
  item('badge_season_10', 'badge', 'Saison · Top 10 %', null, ['season'], 'special'),
  item('badge_season_25', 'badge', 'Saison · Top 25 %', null, ['season'], 'special'),
  item('badge_pass_07', 'badge', 'Sieben Tage', null, ['milestone'], 'fine'),
  item('badge_pass_28', 'badge', 'Vier Wochen', null, ['milestone'], 'special'),
] as const;
export type ItemId = (typeof catalog)[number]['id'];
export const catalogVersion = 1;
export const products = catalog.flatMap(i => i.priceCents
  ? [{ sku: 'permanent_' + i.id, itemId: i.id, priceCents: i.priceCents, currency: i.currency }] : []);
export const weekPass = {
  sku: 'week_pass_v1', currency: 'EUR', priceCents: 99, durationHours: 168, autoRenew: false,
  claimIntervalHours: 24, tokensPerClaim: 1, // proposed, cosmetic only
  dailyThrows: ['throw_gold_coin', 'throw_sushi'],
  milestonesByClaimCount: { 7: 'badge_pass_07', 28: 'badge_pass_28' },
} as const satisfies { dailyThrows: readonly ItemId[]; milestonesByClaimCount: Record<number, ItemId> } & Record<string, unknown>;
export const daily = { timeZone: 'UTC', slots: 3, eligible: catalog.filter(i => i.dailyEligible).map(i => i.id) } as const;
export const loadout = { min: 6, max: 8, fallback: 'emote_nod' as const };

export function validateCatalog(items: readonly ReturnType<typeof item>[] = catalog) {
  const ids = new Set(items.map(i => i.id));
  if (items.length !== ids.size) throw Error('Duplicate item ID');
  for (const i of items) {
    const p = i.priceCents;
    if (!i.id || !i.sources.length || (p !== null && (!Number.isSafeInteger(p) || p < 0))
      || (p === 0) !== i.isFreeBase || (p !== null && p > 0) !== i.sources.includes('purchase')
      || (i.dailyEligible && (i.category !== 'emote' || !i.weekPassIncluded || !p))
      || (i.sources.some(x => x === 'season' || x === 'milestone') && p !== null)) throw Error('Invalid item ' + i.id);
  }
  if (items.filter(i => i.dailyEligible).length < daily.slots) throw Error('Daily pool too small');
  for (const ref of [loadout.fallback, ...weekPass.dailyThrows, ...Object.values(weekPass.milestonesByClaimCount)]) {
    if (!ids.has(ref)) throw Error('Missing item ' + ref);
  }
}
