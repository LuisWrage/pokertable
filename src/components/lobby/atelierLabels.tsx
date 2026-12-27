/** What the Atelier says about a piece or a set: whose it is, what it will cost, why it cannot be worn yet. */
import { KEEPSAKE_TASK, LEAGUE_GOAL } from '../../../shared/challenges/keepsakes';
import { SINGLE_SALE_MIN_CENTS, bundleItems, bundlePhase, bundlesOf, seasons, type Bundle, type ItemId } from '../../../shared/config/catalog.config';
import { catalogItem, equipBundle, sameLoadout, type CosmeticLoadout, type EquipState } from '../../../shared/cosmetics/loadout';

export const CATEGORY_LABEL: Record<string, string> = {
  emote: 'Sticker',
  throw: 'Wurf',
  deck: 'Kartenrücken',
  rim: 'Liga-Rand',
  frame: 'Hocker-Rahmen',
  background: 'Boden',
  badge: 'Abzeichen',
  title: 'Titel',
  chips: 'Chip-Set',
  win: 'Gewinn-Moment',
  table_skin: 'Tisch',
};

export const SLOT_LABEL: Partial<Record<keyof CosmeticLoadout, string>> = {
  deck: 'Kartenrücken', rim: 'Liga-Rand', frame: 'Hocker-Rahmen', chips: 'Chip-Set', win: 'Gewinn-Moment', throw: 'Wurf',
  badge: 'Abzeichen', title: 'Titel', background: 'Boden', tableSkin: 'Tisch',
};

const eurNum = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
export const eur = (cents: number) => eurNum.format(cents / 100);

const monthDe = new Intl.DateTimeFormat('de-DE', { month: 'long', timeZone: 'UTC' });
const dayDe = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', timeZone: 'UTC' });
/** First and last day of a season: "1. Januar bis 31. März". */
export const seasonDays = (s: { startsAt: string; endsAt: string }) =>
  `${dayDe.format(new Date(s.startsAt))} bis ${dayDe.format(new Date(Date.parse(s.endsAt) - 1))}`;

/**
 * How a piece will be sold, as the end of a sentence (luis, 2026-12-21: alone only from 0,99 €; cheaper pieces come in
 * a set or the week pass).
 */
function saleWords(id: string): string | null {
  const item = catalogItem(id);
  if (!item || !item.priceCents) return null;
  if (item.priceCents >= SINGLE_SALE_MIN_CENTS) return `für ${eur(item.priceCents)}`;
  const set = bundlesOf(id).find((b) => b.kind === 'set') ?? bundlesOf(id)[0];
  if (set) return set.kind === 'set' ? `im Set ${set.nameDe}` : `im ${set.nameDe}`;
  return item.weekPassIncluded ? 'im Wochenpass' : null;
}

/** Why a piece cannot be worn yet, in two or three words for the shelf. */
export function lockLabel(state: EquipState, id: string): string {
  const item = catalogItem(id);
  if (state === 'season') {
    const season = seasons.find((x) => x.id === item?.season);
    if (season && Date.now() < Date.parse(season.startsAt)) return `Ab ${monthDe.format(new Date(season.startsAt))}`;
    return 'Nächstes Jahr';
  }
  if (state === 'earned') {
    const src = item?.sources ?? [];
    if (src.includes('league')) return LEAGUE_GOAL[id as ItemId] ?? 'Liga';
    if (KEEPSAKE_TASK[id as ItemId]) return 'Meilenstein';
    if (src.includes('season') || src.includes('milestone')) return 'Kommt später';
    return 'Wochenpass';
  }
  return 'Bald';
}

/** Price and condition of a piece in one sentence. */
export function pieceTerms(id: string | undefined, state: EquipState): string {
  const item = id ? catalogItem(id) : undefined;
  if (!item || item.isFreeBase) return 'Für alle frei.';
  if (state === 'free') return 'Verdient. Das gehört dir für immer.';
  if (state === 'preview') {
    const sale = saleWords(item.id);
    return sale ? `Gerade frei, später ${sale}.` : 'Gerade frei.';
  }
  if (state === 'season') {
    const season = seasons.find((x) => x.id === item.season);
    const sale = saleWords(item.id);
    return season ? `Gibt es vom ${seasonDays(season)}${sale ? ` ${sale}` : ''}.` : 'Noch nicht zu haben.';
  }
  if (state === 'earned') return KEEPSAKE_TASK[item.id] ?? (item.sources.includes('pass') ? 'Kommt mit dem Wochenpass.' : 'Noch nicht zu haben.');
  return 'Das Bild dazu fehlt noch.';
}

/** Price and condition of a set in one sentence. */
export function setTerms(b: Bundle): string {
  const season = setWait(b) ? seasons.find((x) => x.id === b.season) : undefined;
  return season ? `Gibt es vom ${seasonDays(season)} für ${eur(b.priceCents)}.` : `Gerade frei, später für ${eur(b.priceCents)}.`;
}

/** Where a set stands today: sold now, or waiting for its season ("Ab April" / "Nächstes Jahr"). */
export function setWait(b: Bundle): string | null {
  const phase = bundlePhase(b.id);
  if (phase !== 'upcoming' && phase !== 'ended') return null;
  const season = seasons.find((x) => x.id === b.season);
  return phase === 'upcoming' && season ? `Ab ${monthDe.format(new Date(season.startsAt))}` : 'Nächstes Jahr';
}

/** What the set's button says once everything of it that can be worn today is worn; null: there is something to put on. */
export function setWorn(loadout: CosmeticLoadout, id: string): string | null {
  const r = equipBundle(loadout, bundleItems(id));
  if (r.worn === 0 || !sameLoadout(r.loadout, loadout)) return null;
  return r.waiting ? `${r.worn} angelegt, ${r.waiting} folgen` : 'Alles angelegt';
}
