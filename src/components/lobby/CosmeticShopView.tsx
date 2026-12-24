import { useState, type ReactNode } from 'react';
import { KEEPSAKE_TASK, LEAGUE_GOAL } from '../../challenges/keepsakes';
import { CARD_BACK_SRC, STONE_SRC, STOOL_SRC } from '../../config/assets';
import {
  SINGLE_SALE_MIN_CENTS,
  type Bundle,
  bundleItems,
  bundlePhase,
  bundleValueCents,
  bundles,
  bundlesOf,
  catalog,
  type ItemId,
  seasons,
} from '../../config/catalog.config';
import {
  BACKGROUND_IDS,
  BACKGROUND_SRC,
  BADGE_IDS,
  BADGE_SRC,
  CHIP_SKIN_IDS,
  CHIP_SKIN_SRC,
  DECK_BACK_SRC,
  DECK_IDS,
  DEFAULT_TABLE_SKIN,
  EMOTE_BAR_SIZE,
  FRAME_IDS,
  RIM_IDS,
  STICKERS,
  TABLE_SKIN_IDS,
  THROW_ART,
  THROW_IDS,
  TITLE_IDS,
  WIN_IDS,
  canUseSticker,
  catalogItem,
  emoteBar,
  equipBundle,
  equipState,
  stoolSrc,
  tableArt,
  throwItemId,
  tryOnLook,
  type BackgroundId,
  type BadgeId,
  type ChipSkinId,
  type CosmeticLoadout,
  type DeckId,
  type EquipState,
  type RimId,
  type StickerDef,
  type TableSkinId,
  type ThrowId,
  type WinEffectId,
  sameLoadout,
} from '../../cosmetics/loadout';
import { setLoadout, useLoadout } from '../../cosmetics/loadoutStore';
import { setOthersFx, useOthersFx } from '../../cosmetics/fxPrefs';
import { buildStackPile, tableChips } from '../../utils/chipBreakdown';
import ChipStack from '../table/ChipStack';
import WinMoment from '../table/WinMoment';
import { radioKeys } from '../../utils/radioKeys';
import SuitColorChoice from '../common/SuitColorChoice';
import { KyotoSwitch } from '../ui/KyotoSwitch';
import Qty from './Qty';
import AtelierTryOn, { type TryOnSpec } from './AtelierTryOn';


const CATEGORY_LABEL: Record<string, string> = {
  emote: 'Emote',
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
const eurNumber = (cents: number) => eurNum.format(cents / 100);

function priceLabel(cents: number | null): ReactNode {
  if (cents === null) return '';
  return cents === 0 ? 'Gratis' : <Qty value={eurNumber(cents)} unit="€" />;
}

/**
 * How an item will be sold (luis, 2026-12-21): alone only from 0,99 €; cheaper pieces come in a set or the week pass.
 */
function saleLabel(id: string): ReactNode {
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
function lockLabel(state: EquipState, id: string): string {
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

interface Choice {
  /** Value written into the loadout slot; undefined = the default look. */
  value: string | undefined;
  /** Catalog id that decides price and lock (undefined for the default look). */
  itemId: string | undefined;
  name: string;
  exhibit: ReactNode;
}

/** What the try-on shows: one compartment of a shelf, a set, or a catalog row whose art is still to come. */
type TryTarget =
  | { kind: 'item'; slot: keyof CosmeticLoadout; choice: Choice }
  | { kind: 'set'; id: string }
  | { kind: 'catalog'; id: string };

function catalogChoice(value: string, itemId: string, exhibit: ReactNode): Choice {
  return { value, itemId, name: catalogItem(itemId)?.nameDe ?? value, exhibit };
}

/** One compartment of a slot: the real asset as exhibit; a click opens the try-on. */
function Fach({ slot, choice, worn, owned, onTry }: { slot: string; choice: Choice; worn: boolean; owned: readonly string[]; onTry: () => void }) {
  const item = choice.itemId ? catalogItem(choice.itemId) : undefined;
  const state: EquipState = choice.itemId ? equipState(choice.itemId, undefined, owned) : 'free';
  const wearable = state === 'free' || state === 'preview';
  const status = worn ? 'Getragen' : wearable ? 'Tragen' : lockLabel(state, choice.itemId ?? '');
  const label = item ? saleLabel(item.id) : priceLabel(0);
  const single = !!item && item.priceCents !== null && item.priceCents >= SINGLE_SALE_MIN_CENTS;
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      className={`lc-fach${worn ? ' is-open' : ''}${wearable ? '' : ' is-locked'}`}
      data-qa={`equip-${slot}-${choice.value ?? 'default'}`}
      onClick={onTry}
    >
      {choice.exhibit}
      <span className="lc-fach-text">
        <span className="lc-fach-name">{choice.name}</span>
        <span className="lc-fach-foot">
          <span className="lc-fach-price">
            {state === 'preview' && single ? (
              <>
                <s>{label}</s> gratis
              </>
            ) : (
              label
            )}
          </span>
          <span className={`lc-fach-status${worn ? ' is-worn' : ''}`}>{status}</span>
        </span>
      </span>
    </button>
  );
}

function Shelf({ title, note, slot, choices, worn, owned, onTry, small = false }: {
  title: string;
  /** One quiet sentence under the title. */
  note?: string;
  slot: keyof CosmeticLoadout;
  choices: Choice[];
  worn: string | undefined;
  /** Earned pieces of this account. */
  owned: readonly string[];
  onTry: (target: TryTarget) => void;
  small?: boolean;
}) {
  return (
    <>
      <h3 className="lc-shelf-title">{title}</h3>
      {note && <p className="lc-shelf-note">{note}</p>}
      <div className={`lc-vitrine lc-vitrine--equip${small ? ' lc-vitrine--small' : ''}`} role="group" aria-label={title}>
        {choices.map((c) => (
          <Fach key={c.value ?? 'default'} slot={slot} choice={c} worn={worn === c.value} owned={owned} onTry={() => onTry({ kind: 'item', slot, choice: c })} />
        ))}
      </div>
    </>
  );
}

const cardExhibit = (src: string) => (
  <span className="lc-exhibit lc-exhibit--back">
    <span className="lc-exhibit-card">
      <img src={src} alt="" draggable={false} />
    </span>
  </span>
);
const stoolExhibit = (frame?: string, rim?: RimId) => (
  <span className="lc-exhibit lc-exhibit--stool">
    <span className="lc-exhibit-stool">
      <img src={stoolSrc(rim)} alt="" draggable={false} />
      {frame && <span className="lc-stool-ring" data-finish={frame} />}
    </span>
  </span>
);
/** The real ChipStack with the set's glaze (three columns of the player's stack). */
const EXHIBIT_STACK = buildStackPile(1625, tableChips(5, 10), 2);
const chipExhibit = (skin?: (typeof CHIP_SKIN_IDS)[number]) => (
  <span className="lc-exhibit lc-exhibit--object">
    <span className="lc-exhibit-chips lc-exhibit-chipset">
      <ChipStack variant="playerStack" columns={EXHIBIT_STACK} skin={skin} />
    </span>
  </span>
);
/** Rest state of each win moment (the effect's own art), shown on the stool; a hover plays the effect again. */
const WIN_REST_SRC: Record<(typeof WIN_IDS)[number], string> = {
  win_sakura_wind: '/assets/fx/win-sakura-rest.svg',
  win_ink_stroke: '/assets/fx/win-ink-enso.svg',
  win_gold_seam: '/assets/fx/win-gold-seam.svg',
};
function WinExhibit({ effect }: { effect?: (typeof WIN_IDS)[number] }) {
  const [play, setPlay] = useState(0);
  return (
    <span className="lc-exhibit lc-exhibit--stool" onMouseEnter={() => effect && setPlay((n) => n + 1)}>
      <span className="lc-exhibit-stool">
        <img src={STOOL_SRC} alt="" draggable={false} />
        {effect && play === 0 && <img className="lc-win-rest" src={WIN_REST_SRC[effect]} alt="" draggable={false} />}
        {effect && play > 0 && <WinMoment key={play} effect={effect} delay={0} seed={play} subtle={false} />}
      </span>
    </span>
  );
}
const objectExhibit = (src: string | null, text?: string) => (
  <span className="lc-exhibit lc-exhibit--object">
    {src ? <img className="lc-exhibit-object" src={src} alt="" draggable={false} /> : <span className="lc-exhibit-word">{text}</span>}
  </span>
);
/** A title as it stands on the stool: the small line above the player's name. */
const titleExhibit = (title: string) => (
  <span className="lc-exhibit lc-exhibit--object">
    <span className="lc-exhibit-word lc-exhibit-title">
      <span className="lc-exhibit-title-line">{title}</span>
      <span className="lc-exhibit-title-name">Dein Name</span>
    </span>
  </span>
);
const floorExhibit = (src: string) => (
  <span className="lc-exhibit lc-exhibit--floor">
    <img className="lc-exhibit-floor" src={src} alt="" draggable={false} />
  </span>
);

/** The whole table from above, as it stands in the room. */
const tableExhibit = (id: TableSkinId) => (
  <span className="lc-exhibit lc-exhibit--table">
    <img className="lc-exhibit-table" src={tableArt(id).full} alt="" draggable={false} />
  </span>
);

const DECKS: Choice[] = [
  { value: undefined, itemId: undefined, name: 'Indigo-Raute', exhibit: cardExhibit(CARD_BACK_SRC) },
  ...DECK_IDS.map((id) => catalogChoice(id, id, cardExhibit(DECK_BACK_SRC[id]))),
];
const RIMS: Choice[] = [
  { value: undefined, itemId: undefined, name: 'Hinoki', exhibit: stoolExhibit() },
  ...RIM_IDS.map((id) => catalogChoice(id, id, stoolExhibit(undefined, id))),
];
const FRAMES: Choice[] = [
  { value: undefined, itemId: undefined, name: 'Ohne Rahmen', exhibit: stoolExhibit() },
  ...FRAME_IDS.map((id) => catalogChoice(id, id, stoolExhibit(id))),
];
const THROWS: Choice[] = THROW_IDS.map((id) =>
  id === 'tomato'
    ? { value: undefined, itemId: undefined, name: 'Washi-Tomate', exhibit: objectExhibit(THROW_ART.tomato.flight) }
    : catalogChoice(id, throwItemId(id), objectExhibit(THROW_ART[id].flight)),
);
const BADGES: Choice[] = [
  { value: undefined, itemId: undefined, name: 'Ohne Abzeichen', exhibit: objectExhibit(null, '—') },
  ...BADGE_IDS.map((id) => catalogChoice(id, id, objectExhibit(BADGE_SRC[id]))),
];
const TITLES: Choice[] = [
  { value: undefined, itemId: undefined, name: 'Ohne Titel', exhibit: objectExhibit(null, '—') },
  ...TITLE_IDS.map((id) => catalogChoice(id, id, titleExhibit(catalogItem(id)?.nameDe ?? ''))),
];
const CHIPSETS: Choice[] = [
  { value: undefined, itemId: undefined, name: 'Ton, natur', exhibit: chipExhibit() },
  ...CHIP_SKIN_IDS.map((id) => catalogChoice(id, id, chipExhibit(id))),
];
const WINS: Choice[] = [
  { value: undefined, itemId: undefined, name: 'Ohne', exhibit: <WinExhibit /> },
  ...WIN_IDS.map((id) => catalogChoice(id, id, <WinExhibit effect={id} />)),
];
const FLOORS: Choice[] = [
  { value: undefined, itemId: undefined, name: 'Basalt', exhibit: floorExhibit(STONE_SRC) },
  ...BACKGROUND_IDS.map((id) => catalogChoice(id, id, floorExhibit(BACKGROUND_SRC[id]))),
];

const TABLES: Choice[] = TABLE_SKIN_IDS.map((id) => {
  const choice = catalogChoice(id, id, tableExhibit(id));
  return id === DEFAULT_TABLE_SKIN ? { ...choice, value: undefined, itemId: undefined } : choice;
});

const SLOT_LABEL: Partial<Record<keyof CosmeticLoadout, string>> = {
  deck: 'Kartenrücken', rim: 'Liga-Rand', frame: 'Hocker-Rahmen', chips: 'Chip-Set', win: 'Gewinn-Moment', throw: 'Wurf',
  badge: 'Abzeichen', title: 'Titel', background: 'Boden', tableSkin: 'Tisch',
};

/** One sentence on why a piece cannot be worn yet. */
function lockNote(state: EquipState, id: string): string | undefined {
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

/** Small picture of a piece for the try-on list (null: a title, or art still to come). */
function pieceThumb(id: string): ReactNode {
  const item = catalogItem(id);
  if (!item) return null;
  const stool = (over?: ReactNode, rim?: RimId) => (
    <span className="lc-try-mini-stool">
      <img src={stoolSrc(rim)} alt="" draggable={false} />
      {over}
    </span>
  );
  switch (item.category) {
    case 'deck': return (DECK_IDS as readonly string[]).includes(id) ? <img src={DECK_BACK_SRC[id as DeckId]} alt="" /> : null;
    case 'rim': return stool(undefined, id as RimId);
    case 'frame': return (FRAME_IDS as readonly string[]).includes(id) ? stool(<span className="lc-stool-ring" data-finish={id} />) : null;
    case 'chips': return (CHIP_SKIN_IDS as readonly string[]).includes(id) ? (
      <span className="lc-try-mini-chip">
        <img src="/assets/chips/clay-25.webp" alt="" />
        <img src={CHIP_SKIN_SRC[id as ChipSkinId]} alt="" />
      </span>
    ) : null;
    case 'win': return (WIN_IDS as readonly string[]).includes(id) ? stool(<img className="lc-win-rest" src={WIN_REST_SRC[id as WinEffectId]} alt="" />) : null;
    case 'throw': {
      const t = id.slice('throw_'.length) as ThrowId;
      return THROW_IDS.includes(t) ? <img src={THROW_ART[t].flight} alt="" /> : null;
    }
    case 'badge': return (BADGE_IDS as readonly string[]).includes(id) ? <img src={BADGE_SRC[id as BadgeId]} alt="" /> : null;
    case 'background': return (BACKGROUND_IDS as readonly string[]).includes(id) ? <img src={BACKGROUND_SRC[id as BackgroundId]} alt="" /> : null;
    case 'table_skin': return <img src={tableArt(id as TableSkinId).full} alt="" />;
    case 'emote': {
      const sticker = STICKERS.find((x) => x.itemId === id);
      return sticker ? <img src={sticker.src} alt="" /> : null;
    }
    default: return null;
  }
}

/** Price line of one piece, as its compartment shows it. */
function itemPrice(id: string | undefined): ReactNode {
  if (!id) return priceLabel(0);
  const item = catalogItem(id);
  if (!item) return null;
  const single = item.priceCents !== null && item.priceCents >= SINGLE_SALE_MIN_CENTS;
  if (equipState(id) === 'preview' && single) return <><s>{saleLabel(id)}</s> <span className="is-gold">gratis in der Vorschau</span></>;
  return saleLabel(id) || (item.sources.includes('season') ? 'Saison' : item.sources.includes('milestone') ? 'Meilenstein' : item.sources.includes('league') ? 'Verdient in der Rangliste' : 'Wochenpass');
}

function buildTryOn(
  target: TryTarget,
  loadout: CosmeticLoadout,
  owned: readonly string[],
  actions: { wear: (patch: Partial<CosmeticLoadout>) => void; close: () => void },
): TryOnSpec {
  if (target.kind === 'set') {
    const b = bundles.find((x) => x.id === target.id) as Bundle;
    const items = bundleItems(b.id);
    const { look, shown, missing } = tryOnLook(loadout, items);
    const wait = setWait(b) ?? setWorn(loadout, b.id);
    const cats = shown.map((id) => catalogItem(id)?.category);
    return {
      key: `set:${b.id}`,
      kicker: 'Set',
      title: b.nameDe,
      look,
      playWin: cats.includes('win'),
      playThrow: cats.includes('throw'),
      price: (
        <>
          <s><Qty value={eurNumber(bundleValueCents(b.id))} unit="€" /></s>
          <Qty value={eurNumber(b.priceCents)} unit="€" />
          <span>für {items.length} Stücke</span>
        </>
      ),
      note: missing.length ? `Grafik folgt: ${missing.map((id) => catalogItem(id)?.nameDe ?? id).join(', ')}.` : undefined,
      pieces: items.map((id) => {
        const state = equipState(id);
        return {
          id,
          name: catalogItem(id)?.nameDe ?? id,
          thumb: pieceThumb(id),
          status: state === 'free' || state === 'preview' ? '' : state === 'soon' ? 'Grafik folgt' : lockLabel(state, id),
        };
      }),
      action: wait
        ? { label: wait, enabled: false, run: () => {} }
        : {
            label: 'Set anlegen',
            enabled: true,
            run: () => {
              wearSet(loadout, b.id);
              actions.close();
            },
          },
    };
  }
  if (target.kind === 'catalog') {
    const item = catalogItem(target.id);
    const state = equipState(target.id);
    return {
      key: `catalog:${target.id}`,
      kicker: CATEGORY_LABEL[item?.category ?? ''] ?? '',
      title: item?.nameDe ?? target.id,
      look: loadout,
      playWin: false,
      playThrow: false,
      price: itemPrice(target.id),
      note: lockNote(state === 'preview' ? 'soon' : state, target.id) ?? lockNote('soon', target.id),
      action: { label: state === 'free' ? 'Basis' : lockLabel(state, target.id), enabled: false, run: () => {} },
    };
  }
  const { slot, choice } = target;
  const id = choice.itemId;
  const state: EquipState = id ? equipState(id, undefined, owned) : 'free';
  const wearable = state === 'free' || state === 'preview';
  const worn = loadout[slot] === choice.value;
  const look = id ? tryOnLook(loadout, [id]).look : (() => { const l = { ...loadout }; delete l[slot]; return l; })();
  return {
    key: `item:${slot}:${choice.value ?? 'default'}`,
    kicker: (id ? CATEGORY_LABEL[catalogItem(id)?.category ?? ''] : SLOT_LABEL[slot]) ?? '',
    title: choice.name,
    look,
    playWin: slot === 'win' && !!look.win,
    playThrow: slot === 'throw',
    price: itemPrice(id),
    note: wearable ? undefined : lockNote(state, id ?? ''),
    action: worn
      ? { label: 'Getragen', enabled: false, run: () => {} }
      : wearable
        ? {
            label: 'Tragen',
            enabled: true,
            run: () => {
              actions.wear({ [slot]: choice.value } as Partial<CosmeticLoadout>);
              actions.close();
            },
          }
        : { label: lockLabel(state, id ?? ''), enabled: false, run: () => {} },
  };
}

/** Catalog items that have no shelf yet (shown as quiet hairline rows). */
const SHELVED = new Set<string>([
  ...DECK_IDS, ...RIM_IDS, ...FRAME_IDS, ...BADGE_IDS, ...TITLE_IDS, ...BACKGROUND_IDS, ...THROW_IDS.map(throwItemId),
  ...CHIP_SKIN_IDS, ...WIN_IDS, ...TABLE_SKIN_IDS,
  ...STICKERS.flatMap((s) => (s.itemId ? [s.itemId] : [])),
]);
const LATER = catalog.filter((i) => !SHELVED.has(i.id));

/**
 * Sticker tray editor: the eight places of the tray on top, all stickers below. Pick a place, then a sticker; a
 * sticker that already sits elsewhere swaps places. The tray always holds eight (menu geometry, keys 1-8).
 */
function EmoteShelf({ chosen, onChange }: { chosen: string[] | undefined; onChange: (ids: string[]) => void }) {
  const bar = emoteBar(chosen);
  const [slot, setSlot] = useState(0);
  const put = (s: StickerDef) => {
    if (!canUseSticker(s.id)) return;
    const ids = bar.map((b) => b.id);
    const at = ids.indexOf(s.id);
    if (at === slot) return;
    if (at >= 0) [ids[at], ids[slot]] = [ids[slot], ids[at]];
    else ids[slot] = s.id;
    onChange(ids);
    setSlot((slot + 1) % EMOTE_BAR_SIZE);
  };
  return (
    <>
      <h3 className="lc-shelf-title">Sticker-Leiste · Platz wählen, dann Sticker</h3>
      <div className="lc-emote-bar" role="radiogroup" aria-label="Plätze der Sticker-Leiste" data-qa="emote-bar" onKeyDown={radioKeys}>
        {bar.map((s, i) => (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={slot === i}
            tabIndex={slot === i ? 0 : -1}
            className={`lc-emote-slot${slot === i ? ' is-picked' : ''}`}
            data-qa={`emote-slot-${i}`}
            onClick={() => setSlot(i)}
          >
            <img src={s.src} alt={s.label} draggable={false} />
            <span className="lc-emote-key lc-num">{i + 1}</span>
          </button>
        ))}
      </div>
      <div className="lc-emote-pool" data-qa="emote-pool">
        {STICKERS.map((s) => {
          const state: EquipState = s.itemId ? equipState(s.itemId) : 'free';
          const usable = canUseSticker(s.id);
          const inBar = bar.some((b) => b.id === s.id);
          const label = s.itemId ? saleLabel(s.itemId) : '';
          return (
            <button
              key={s.id}
              type="button"
              className={`lc-emote${inBar ? ' is-in' : ''}${usable ? '' : ' is-locked'}`}
              aria-disabled={!usable}
              data-qa={`emote-${s.id}`}
              title={s.label}
              onClick={() => put(s)}
            >
              <img src={s.src} alt="" draggable={false} />
              <span className="lc-emote-name">{s.label}</span>
              <span className="lc-emote-price">
                {state === 'preview' ? (
                  label
                ) : usable ? (
                  'Basis'
                ) : (
                  lockLabel(state, s.itemId ?? '')
                )}
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}

/** Where a set stands today: sold now, or waiting for its season ("Ab April" / "Nächstes Jahr"). */
function setWait(b: Bundle): string | null {
  const phase = bundlePhase(b.id);
  if (phase !== 'upcoming' && phase !== 'ended') return null;
  const season = seasons.find((x) => x.id === b.season);
  return phase === 'upcoming' && season ? `Ab ${monthDe.format(new Date(season.startsAt))}` : 'Nächstes Jahr';
}

/** Wears every piece of a set that can be worn today. */
function wearSet(loadout: CosmeticLoadout, id: string): void {
  setLoadout(equipBundle(loadout, bundleItems(id)).loadout);
}

/** What the set's button says once everything of it that can be worn today is worn; null: there is something to put on. */
function setWorn(loadout: CosmeticLoadout, id: string): string | null {
  const r = equipBundle(loadout, bundleItems(id));
  if (r.worn === 0 || !sameLoadout(r.loadout, loadout)) return null;
  return r.waiting ? `${r.worn} angelegt, ${r.waiting} folgen` : 'Alles angelegt';
}

/**
 * Sets: one theme, several pieces, 30 to 40 % below their single prices (the only way small pieces will be sold).
 * Nothing is bought yet; a tap on the row opens the try-on, "Anlegen" wears every piece that can be worn today.
 */
function SetShelf({ loadout, onTry }: {
  loadout: CosmeticLoadout;
  onTry: (target: TryTarget) => void;
}) {
  const sets: readonly Bundle[] = bundles.filter((b) => b.kind === 'set');
  return (
    <>
      <h3 className="lc-shelf-title">Sets · ein Thema, günstiger als einzeln · antippen zum Ansehen</h3>
      <ul className="lc-later lc-sets" data-qa="shop-sets">
        {sets.map((b) => {
          const parts = b.entries.map((e) => {
            const pack = bundles.find((x) => x.id === e);
            return pack ? `${pack.nameDe} (${pack.entries.length})` : catalogItem(e)?.nameDe ?? e;
          });
          const value = bundleValueCents(b.id);
          const wait = setWait(b);
          const worn = setWorn(loadout, b.id);
          return (
            <li key={b.id} className="lc-set-row is-tappable" data-qa={`set-${b.id}`}>
              <button
                type="button"
                className="lc-set-name lc-row-open"
                aria-haspopup="dialog"
                data-qa={`set-open-${b.id}`}
                onClick={() => onTry({ kind: 'set', id: b.id })}
              >
                {b.nameDe}
              </button>
              <span className="lc-set-parts">{parts.join(' · ')}</span>
              <span className="lc-set-price">
                <s><Qty value={eurNumber(value)} unit="€" /></s>
                <Qty value={eurNumber(b.priceCents)} unit="€" />
              </span>
              <button
                type="button"
                className="lc-set-wear"
                data-qa={`set-wear-${b.id}`}
                disabled={!!(wait ?? worn)}
                onClick={() => wearSet(loadout, b.id)}
              >
                {wait ?? worn ?? 'Anlegen'}
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** Next season: what can be bought while it runs and what is earned by playing it. */
function SeasonNote() {
  const season = seasons[0];
  const items = catalog.filter((i) => i.season === season.id);
  const buy = items.filter((i) => i.sources.includes('purchase')).map((i) => i.nameDe);
  const earn = items.filter((i) => !i.sources.includes('purchase')).map((i) => i.nameDe);
  const from = new Date(season.startsAt);
  const to = new Date(Date.parse(season.endsAt) - 1);
  const day = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  return (
    <p className="lc-season-note" data-qa="season-note">
      <span className="lc-season-name">{season.nameDe}</span>
      <span>
        {day.format(from)} bis {day.format(to)}. Zu kaufen, solange sie läuft: {buy.join(', ')}. Erspielt mit
        Ranglisten-Händen: {earn.join(', ')}. Saison-Stücke kommen nach einem Jahr wieder.
      </span>
    </p>
  );
}

/**
 * Atelier: everything a player can wear (card back, stool frame, sticker tray, throw motif, badge, title, floor, table) and
 * what the catalog plans. Nothing can be bought yet. Finished purchasable items are free to wear during the preview
 * phase; pass, season and milestone items stay locked until they are earned (`owned`). The choice is stored on this device and sent to the table on
 * join (and live while seated), where the server checks it again. The floor stays in the own view.
 */
export default function CosmeticShopView({ owned }: { owned: readonly string[] }) {
  const loadout = useLoadout();
  const othersFx = useOthersFx();
  const wear = (patch: Partial<CosmeticLoadout>) => setLoadout({ ...loadout, ...patch });
  const [target, setTarget] = useState<TryTarget | null>(null);
  const close = () => setTarget(null);
  const spec = target ? buildTryOn(target, loadout, owned, { wear, close }) : null;

  return (
    <section className="lc-sheet lc-shop" data-qa="shop" aria-label="Atelier">
      <header className="lc-sheet-head">
        <div className="lc-sheet-heading">
          <h2 className="lc-sheet-title">Atelier</h2>
          <p className="lc-sheet-sub">Was du trägst, sieht jeder am Tisch. Den Boden siehst nur du. Kaufen kommt später.</p>
        </div>
        <div className="lc-wallet">
          <p className="lc-wallet-note">Vorschau · fertige Stücke gratis tragen</p>
        </div>
      </header>

      <Shelf title="Kartenrücken" slot="deck" choices={DECKS} worn={loadout.deck} owned={owned} onTry={setTarget} />
      <h3 className="lc-shelf-title">Kartenfarben · siehst nur du</h3>
      <div className="lc-suit-colors"><SuitColorChoice /></div>
      <Shelf
        title="Tische" note="Wird für alle Spieler sichtbar, wenn du selbst einen Tisch erstellst."
        slot="tableSkin" choices={TABLES} worn={loadout.tableSkin} owned={owned} onTry={setTarget}
      />
      <Shelf title="Liga-Rand · verdient mit Ranking Points, bleibt für immer" slot="rim" choices={RIMS} worn={loadout.rim} owned={owned} onTry={setTarget} />
      <Shelf title="Hocker-Rahmen" slot="frame" choices={FRAMES} worn={loadout.frame} owned={owned} onTry={setTarget} />
      <Shelf title="Chip-Set · deine Chips, für alle am Tisch zu sehen" slot="chips" choices={CHIPSETS} worn={loadout.chips} owned={owned} onTry={setTarget} />
      <Shelf title="Gewinn-Moment · nach einem Showdown oder ab 20 BB Pot" slot="win" choices={WINS} worn={loadout.win} owned={owned} onTry={setTarget} />
      <div className="lc-switch-row">
        <span id="fx-others-label">Gewinn-Momente der anderen dezent zeigen</span>
        <KyotoSwitch
          checked={othersFx === 'subtle'}
          onChange={(on) => setOthersFx(on ? 'subtle' : 'full')}
          aria-labelledby="fx-others-label"
        />
      </div>
      <EmoteShelf chosen={loadout.emotes} onChange={(ids) => wear({ emotes: ids })} />
      <Shelf title="Wurf-Motiv für die verdiente Tomate" slot="throw" choices={THROWS} worn={loadout.throw} owned={owned} onTry={setTarget} small />
      <Shelf title="Abzeichen am Hocker" slot="badge" choices={BADGES} worn={loadout.badge} owned={owned} onTry={setTarget} small />
      <Shelf title="Titel über dem Namen" slot="title" choices={TITLES} worn={loadout.title} owned={owned} onTry={setTarget} small />
      <Shelf title="Boden um den Tisch" slot="background" choices={FLOORS} worn={loadout.background} owned={owned} onTry={setTarget} />

      <SetShelf loadout={loadout} onTry={setTarget} />
      <SeasonNote />

      {LATER.length > 0 && (
        <>
          <h3 className="lc-shelf-title">Im Katalog · Grafik folgt</h3>
          <ul className="lc-later" data-qa="shop-later">
            {LATER.map((i) => {
              const s = equipState(i.id);
              return (
                <li key={i.id} className="lc-later-row is-tappable" data-qa={`shop-item-${i.id}`}>
                  <span className="lc-later-cat">{CATEGORY_LABEL[i.category] ?? i.category}</span>
                  <button type="button" className="lc-later-name lc-row-open" aria-haspopup="dialog" onClick={() => setTarget({ kind: 'catalog', id: i.id })}>
                    {i.nameDe}
                  </button>
                  <span className="lc-later-price">
                    {saleLabel(i.id)}
                  </span>
                  <span className="lc-later-status">{s === 'free' ? 'Basis' : lockLabel(s, i.id)}</span>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <div className="lc-shop-end" aria-hidden />
      <AtelierTryOn spec={spec} onClose={close} />
    </section>
  );
}
