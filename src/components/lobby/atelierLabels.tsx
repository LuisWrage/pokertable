/** What the Atelier says about a piece or a set: price, how it is sold, why it cannot be worn yet. */
import type { ReactNode } from 'react';
import { KEEPSAKE_TASK, LEAGUE_GOAL } from '../../../shared/challenges/keepsakes';
import { SINGLE_SALE_MIN_CENTS, bundleItems, bundlePhase, bundlesOf, seasons, type Bundle, type ItemId } from '../../../shared/config/catalog.config';
import { catalogItem, equipBundle, equipState, sameLoadout, type CosmeticLoadout, type EquipState } from '../../../shared/cosmetics/loadout';
import Qty from './Qty';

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

const eurNum = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const eurNumber = (cents: number) => eurNum.format(cents / 100);

export function priceLabel(cents: number | null): ReactNode {
  if (cents === null) return '';
  return cents === 0 ? 'Gratis' : <Qty value={eurNumber(cents)} unit="€" />;
}

/**
 * How an item will be sold (luis, 2026-12-21): alone only from 0,99 €; cheaper pieces come in a set or the week pass.
 */
export function saleLabel(id: string): ReactNode {
  const item = catalogItem(id);
  if (!item || item.priceCents === null) return '';
  if (item.priceCents === 0 || item.priceCents >= SINGLE_SALE_MIN_CENTS) return priceLabel(item.priceCents);
  const set = bundlesOf(id).find((b) => b.kind === 'set') ?? bundlesOf(id)[0];
  if (set) return `Set ${set.nameDe.replace('Sticker-Paket ', '')}`;
  if (item.weekPassIncluded) return 'Wochenpass';
  return priceLabel(item.priceCents);
}

const monthDe = new Intl.DateTimeFormat('de-DE', { month: 'long', timeZone: 'UTC' });

/** What a locked item says instead of "Tragen". */
export function lockLabel(state: EquipState, id: string): string {
  const item = catalogItem(id);
  if (state === 'season') {
    const season = seasons.find((x) => x.id === item?.season);
    if (season && Date.now() < Date.parse(season.startsAt)) return `Ab ${monthDe.format(new Date(season.startsAt))}`;
    return 'Nächstes Jahr';
  }
  if (state === 'earned') {
    const src = item?.sources ?? [];
    if (src.includes('season')) return 'Saison';
    if (src.includes('milestone')) return 'Meilenstein';
    if (src.includes('league')) return LEAGUE_GOAL[id as ItemId] ?? 'Liga';
    return 'Wochenpass';
  }
  return 'Bald';
}

export const SLOT_LABEL: Partial<Record<keyof CosmeticLoadout, string>> = {
  deck: 'Kartenrücken', rim: 'Liga-Rand', frame: 'Hocker-Rahmen', chips: 'Chip-Set', win: 'Gewinn-Moment', throw: 'Wurf',
  badge: 'Abzeichen', title: 'Titel', background: 'Boden', tableSkin: 'Tisch',
};

/** One sentence on why a piece cannot be worn yet. */
export function lockNote(state: EquipState, id: string): string | undefined {
  const item = catalogItem(id);
  if (!item) return undefined;
  if (state === 'season') {
    const season = seasons.find((x) => x.id === item.season);
    if (!season) return undefined;
    const day = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', timeZone: 'UTC' });
    return `Gibt es nur in der Saison „${season.nameDe}“, ${day.format(new Date(season.startsAt))} bis ${day.format(new Date(Date.parse(season.endsAt) - 1))}.`;
  }
  if (state === 'earned') {
    if (item.sources.includes('season')) return 'Wird in der Saison mit Ranglisten-Händen erspielt.';
    if (item.sources.includes('milestone') || item.sources.includes('league')) return KEEPSAKE_TASK[item.id] ?? 'Wird als Meilenstein verdient.';
    return 'Kommt mit dem Wochenpass.';
  }
  if (state === 'soon') return 'Die Grafik folgt. Dann siehst du es hier an deinem Platz.';
  return undefined;
}

/** Price line of one piece, as its compartment shows it. */
export function itemPrice(id: string | undefined): ReactNode {
  if (!id) return priceLabel(0);
  const item = catalogItem(id);
  if (!item) return null;
  const single = item.priceCents !== null && item.priceCents >= SINGLE_SALE_MIN_CENTS;
  if (equipState(id) === 'preview' && single) return <><s>{saleLabel(id)}</s> <span className="is-gold">gratis in der Vorschau</span></>;
  return saleLabel(id) || (item.sources.includes('season') ? 'Saison' : item.sources.includes('milestone') ? 'Meilenstein' : item.sources.includes('league') ? 'Verdient in der Rangliste' : 'Wochenpass');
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
