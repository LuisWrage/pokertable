import { useState, type ReactNode } from 'react';
import { CARD_BACK_SRC } from '../../config/assets';
import {
  SINGLE_SALE_MIN_CENTS,
  type Bundle,
  bundleItems,
  bundlePhase,
  bundleValueCents,
  bundles,
  bundlesOf,
  catalog,
  seasons,
} from '../../config/catalog.config';
import {
  BACKGROUND_IDS,
  BACKGROUND_SRC,
  BADGE_IDS,
  BADGE_SRC,
  CHIP_SKIN_IDS,
  DECK_BACK_SRC,
  DECK_IDS,
  EMOTE_BAR_SIZE,
  FRAME_IDS,
  STICKERS,
  THROW_ART,
  THROW_IDS,
  TITLE_IDS,
  WIN_IDS,
  canUseSticker,
  catalogItem,
  emoteBar,
  equipBundle,
  equipState,
  throwItemId,
  type CosmeticLoadout,
  type EquipState,
  type StickerDef,
} from '../../cosmetics/loadout';
import { setLoadout, useLoadout } from '../../cosmetics/loadoutStore';
import { setOthersFx, useOthersFx } from '../../cosmetics/fxPrefs';
import ChipStack from '../table/ChipStack';
import WinMoment from '../table/WinMoment';
import { KyotoSwitch } from '../ui/KyotoSwitch';
import Qty from './Qty';
import '../../styles/kyoto-cosmetics.css';

const STOOL_SRC = '/assets/raster/stool-topdown.webp';
const STONE_SRC = '/assets/raster/floor-stone.webp';

const CATEGORY_LABEL: Record<string, string> = {
  emote: 'Emote',
  throw: 'Wurf',
  deck: 'Kartenrücken',
  frame: 'Hocker-Rahmen',
  background: 'Boden',
  badge: 'Abzeichen',
  title: 'Titel',
  chips: 'Chip-Set',
  win: 'Gewinn-Moment',
};

const eur = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const eurNum = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const eurNumber = (cents: number) => eurNum.format(cents / 100);

function priceLabel(cents: number | null): string {
  if (cents === null) return '';
  return cents === 0 ? 'Gratis' : eur.format(cents / 100);
}

/**
 * How an item will be sold (luis, 2026-12-21): alone only from 0,99 €; cheaper pieces come in a set or the week pass.
 */
function saleLabel(id: string): string {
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

function catalogChoice(value: string, itemId: string, exhibit: ReactNode): Choice {
  return { value, itemId, name: catalogItem(itemId)?.nameDe ?? value, exhibit };
}

/** One compartment of a slot: the real asset as exhibit; a click wears it at once (radio semantics per slot). */
function Fach({ slot, choice, worn, onWear }: { slot: string; choice: Choice; worn: boolean; onWear: () => void }) {
  const item = choice.itemId ? catalogItem(choice.itemId) : undefined;
  const state: EquipState = choice.itemId ? equipState(choice.itemId) : 'free';
  const wearable = state === 'free' || state === 'preview';
  const status = worn ? 'Getragen' : wearable ? 'Tragen' : lockLabel(state, choice.itemId ?? '');
  const label = item ? saleLabel(item.id) : priceLabel(0);
  const single = !!item && item.priceCents !== null && item.priceCents >= SINGLE_SALE_MIN_CENTS;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={worn}
      aria-disabled={!wearable}
      className={`lc-fach${worn ? ' is-open' : ''}${wearable ? '' : ' is-locked'}`}
      data-qa={`equip-${slot}-${choice.value ?? 'default'}`}
      onClick={() => wearable && !worn && onWear()}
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

function Shelf({ title, slot, choices, worn, onWear, small = false }: {
  title: string;
  slot: keyof CosmeticLoadout;
  choices: Choice[];
  worn: string | undefined;
  onWear: (value: string | undefined) => void;
  small?: boolean;
}) {
  return (
    <>
      <h3 className="lc-shelf-title">{title}</h3>
      <div className={`lc-vitrine lc-vitrine--equip${small ? ' lc-vitrine--small' : ''}`} role="radiogroup" aria-label={title}>
        {choices.map((c) => (
          <Fach key={c.value ?? 'default'} slot={slot} choice={c} worn={worn === c.value} onWear={() => onWear(c.value)} />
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
const stoolExhibit = (frame?: string) => (
  <span className="lc-exhibit lc-exhibit--stool">
    <span className="lc-exhibit-stool">
      <img src={STOOL_SRC} alt="" draggable={false} />
      {frame && <span className="lc-stool-ring" data-finish={frame} />}
    </span>
  </span>
);
/** The real ChipStack with the set's glaze (three columns of the player's stack). */
const chipExhibit = (skin?: (typeof CHIP_SKIN_IDS)[number]) => (
  <span className="lc-exhibit lc-exhibit--object">
    <span className="lc-exhibit-chips lc-exhibit-chipset">
      <ChipStack amount={1625} variant="playerStack" seatIndex={2} skin={skin} />
    </span>
  </span>
);
/** Rest state of each win moment (the effect's own art), shown on the stool; a hover plays the effect again. */
const WIN_REST_SRC: Record<(typeof WIN_IDS)[number], string> = {
  win_sakura_wind: '/assets/fx/win-sakura-rest.svg',
  win_ink_stroke: '/assets/fx/win-ink-enso.svg',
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

const DECKS: Choice[] = [
  { value: undefined, itemId: undefined, name: 'Indigo-Raute', exhibit: cardExhibit(CARD_BACK_SRC) },
  ...DECK_IDS.map((id) => catalogChoice(id, id, cardExhibit(DECK_BACK_SRC[id]))),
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

/** Catalog items that have no shelf yet (shown as quiet hairline rows). */
const SHELVED = new Set<string>([
  ...DECK_IDS, ...FRAME_IDS, ...BADGE_IDS, ...TITLE_IDS, ...BACKGROUND_IDS, ...THROW_IDS.map(throwItemId),
  ...CHIP_SKIN_IDS, ...WIN_IDS,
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
      <div className="lc-emote-bar" role="radiogroup" aria-label="Plätze der Sticker-Leiste" data-qa="emote-bar">
        {bar.map((s, i) => (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={slot === i}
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

/**
 * Sets: one theme, several pieces, 30 to 40 % below their single prices (the only way small pieces will be sold).
 * Nothing is bought yet; "Anlegen" wears every piece of the set that can be worn today.
 */
function SetShelf({ loadout }: { loadout: CosmeticLoadout }) {
  const [note, setNote] = useState<{ id: string; text: string } | null>(null);
  const sets: readonly Bundle[] = bundles.filter((b) => b.kind === 'set');
  return (
    <>
      <h3 className="lc-shelf-title">Sets · ein Thema, günstiger als einzeln</h3>
      <ul className="lc-later lc-sets" data-qa="shop-sets">
        {sets.map((b) => {
          const parts = b.entries.map((e) => {
            const pack = bundles.find((x) => x.id === e);
            return pack ? `${pack.nameDe} (${pack.entries.length})` : catalogItem(e)?.nameDe ?? e;
          });
          const value = bundleValueCents(b.id);
          const phase = bundlePhase(b.id);
          const season = seasons.find((x) => x.id === b.season);
          const waits = phase === 'upcoming' || phase === 'ended';
          const waitLabel = phase === 'upcoming' && season ? `Ab ${monthDe.format(new Date(season.startsAt))}` : 'Nächstes Jahr';
          return (
            <li key={b.id} className="lc-set-row" data-qa={`set-${b.id}`}>
              <span className="lc-set-name">{b.nameDe}</span>
              <span className="lc-set-parts">{parts.join(' · ')}</span>
              <span className="lc-set-price">
                <s><Qty value={eurNumber(value)} unit="€" /></s>
                <Qty value={eurNumber(b.priceCents)} unit="€" />
              </span>
              <button
                type="button"
                className="lc-set-wear"
                data-qa={`set-wear-${b.id}`}
                disabled={waits}
                onClick={() => {
                  const r = equipBundle(loadout, bundleItems(b.id));
                  setLoadout(r.loadout);
                  setNote({ id: b.id, text: r.waiting ? `${r.worn} angelegt, ${r.waiting} folgen` : 'Alles angelegt' });
                }}
              >
                {waits ? waitLabel : note?.id === b.id ? note.text : 'Anlegen'}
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
      <span className="lc-season-name">Saison 1 · {season.nameDe}</span>
      <span>
        {day.format(from)} bis {day.format(to)}. Zu kaufen, solange sie läuft: {buy.join(', ')}. Erspielt mit
        Ranglisten-Händen: {earn.join(', ')}. Saison-Stücke kommen nach einem Jahr wieder.
      </span>
    </p>
  );
}

/**
 * Atelier: everything a player can wear (card back, stool frame, sticker tray, throw motif, badge, title, floor) and
 * what the catalog plans. Nothing can be bought yet. Finished purchasable items are free to wear during the preview
 * phase; pass, season and milestone items stay locked. The choice is stored on this device and sent to the table on
 * join (and live while seated), where the server checks it again. The floor stays in the own view.
 */
export default function CosmeticShopView() {
  const loadout = useLoadout();
  const othersFx = useOthersFx();
  const wear = (patch: Partial<CosmeticLoadout>) => setLoadout({ ...loadout, ...patch });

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

      <Shelf title="Kartenrücken" slot="deck" choices={DECKS} worn={loadout.deck} onWear={(v) => wear({ deck: v as CosmeticLoadout['deck'] })} />
      <Shelf title="Hocker-Rahmen" slot="frame" choices={FRAMES} worn={loadout.frame} onWear={(v) => wear({ frame: v as CosmeticLoadout['frame'] })} />
      <Shelf title="Chip-Set · Glasur und Inlay, die Wertfarben bleiben" slot="chips" choices={CHIPSETS} worn={loadout.chips} onWear={(v) => wear({ chips: v as CosmeticLoadout['chips'] })} />
      <Shelf title="Gewinn-Moment · nach einem Showdown oder ab 20 BB Pot" slot="win" choices={WINS} worn={loadout.win} onWear={(v) => wear({ win: v as CosmeticLoadout['win'] })} />
      <div className="lc-switch-row">
        <span id="fx-others-label">Gewinn-Momente der anderen dezent zeigen</span>
        <KyotoSwitch
          checked={othersFx === 'subtle'}
          onChange={(on) => setOthersFx(on ? 'subtle' : 'full')}
          aria-labelledby="fx-others-label"
        />
      </div>
      <EmoteShelf chosen={loadout.emotes} onChange={(ids) => wear({ emotes: ids })} />
      <Shelf title="Wurf-Motiv für die verdiente Tomate" slot="throw" choices={THROWS} worn={loadout.throw} onWear={(v) => wear({ throw: v as CosmeticLoadout['throw'] })} small />
      <Shelf title="Abzeichen am Hocker" slot="badge" choices={BADGES} worn={loadout.badge} onWear={(v) => wear({ badge: v as CosmeticLoadout['badge'] })} small />
      <Shelf title="Titel über dem Namen" slot="title" choices={TITLES} worn={loadout.title} onWear={(v) => wear({ title: v as CosmeticLoadout['title'] })} small />
      <Shelf title="Boden um den Tisch" slot="background" choices={FLOORS} worn={loadout.background} onWear={(v) => wear({ background: v as CosmeticLoadout['background'] })} />

      <SetShelf loadout={loadout} />
      <SeasonNote />

      {LATER.length > 0 && (
        <>
          <h3 className="lc-shelf-title">Im Katalog · Grafik folgt</h3>
          <ul className="lc-later" data-qa="shop-later">
            {LATER.map((i) => {
              const s = equipState(i.id);
              return (
                <li key={i.id} className="lc-later-row" data-qa={`shop-item-${i.id}`}>
                  <span className="lc-later-cat">{CATEGORY_LABEL[i.category] ?? i.category}</span>
                  <span className="lc-later-name">{i.nameDe}</span>
                  <span className="lc-later-price">
                    {i.priceCents !== null && i.priceCents >= SINGLE_SALE_MIN_CENTS ? (
                      <Qty value={eurNumber(i.priceCents)} unit="€" />
                    ) : (
                      saleLabel(i.id)
                    )}
                  </span>
                  <span className="lc-later-status">{s === 'free' ? 'Basis' : lockLabel(s, i.id)}</span>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <div className="lc-shop-end" aria-hidden />
    </section>
  );
}
