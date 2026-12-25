import { useState } from 'react';
import { SINGLE_SALE_MIN_CENTS, bundleValueCents, bundles, catalog, seasons, type Bundle } from '../../../shared/config/catalog.config';
import {
  BACKGROUND_IDS,
  BADGE_IDS,
  CHIP_SKIN_IDS,
  DECK_IDS,
  EMOTE_BAR_SIZE,
  FRAME_IDS,
  RIM_IDS,
  STICKERS,
  TABLE_SKIN_IDS,
  THROW_IDS,
  TITLE_IDS,
  WIN_IDS,
  canUseSticker,
  catalogItem,
  emoteBar,
  equipState,
  throwItemId,
  type CosmeticLoadout,
  type EquipState,
  type StickerDef,
} from '../../../shared/cosmetics/loadout';
import { setOthersFx, useOthersFx } from '../../cosmetics/fxPrefs';
import { setLoadout, useLoadout } from '../../cosmetics/loadoutStore';
import { radioKeys } from '../../utils/radioKeys';
import SuitColorChoice from '../common/SuitColorChoice';
import { KyotoSwitch } from '../ui/KyotoSwitch';
import AtelierTryOn from './AtelierTryOn';
import Qty from './Qty';
import { CATEGORY_LABEL, eurNumber, lockLabel, priceLabel, saleLabel, setWait, setWorn } from './atelierLabels';
import { BADGES, CHIPSETS, DECKS, FLOORS, FRAMES, RIMS, TABLES, THROWS, TITLES, WINS, type Choice } from './atelierPieces';
import { buildTryOn, wearSet, type TryTarget } from './atelierTryOnSpec';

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
