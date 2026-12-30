import { useState, type CSSProperties } from 'react';
import { bundleItems, bundles, catalog, seasons, type Bundle } from '../../../shared/config/catalog.config';
import {
  EMOTE_BAR_SIZE,
  STICKERS,
  canUseSticker,
  catalogItem,
  emoteBar,
  equipState,
  isComplete,
  type CosmeticLoadout,
  type EquipState,
  type StickerDef,
} from '../../../shared/cosmetics/loadout';
import { setOthersFx, useOthersFx } from '../../cosmetics/fxPrefs';
import { setLoadout, useLoadout } from '../../cosmetics/loadoutStore';
import { listNames } from '../../social/socialWords';
import { feel } from '../../utils/feel';
import { radioKeys } from '../../utils/radioKeys';
import SuitColorChoice from '../common/SuitColorChoice';
import HudIcon from '../hud/HudIcon';
import { KyotoSwitch } from '../ui/KyotoSwitch';
import AtelierTryOn from './AtelierTryOn';
import Qty from './Qty';
import { eurNumber, lockLabel, saleLabel, setWait, setWorn } from './atelierLabels';
import { BADGES, CHIPSETS, DECKS, FLOORS, FRAMES, RIMS, TABLES, THROWS, TITLES, WINS, type Choice } from './atelierPieces';
import { buildTryOn, wearSet, type TryTarget } from './atelierTryOnSpec';

/** One compartment of a slot: the real asset as exhibit; a click opens the try-on. */
function Fach({ slot, choice, worn, owned, onTry }: { slot: string; choice: Choice; worn: boolean; owned: readonly string[]; onTry: () => void }) {
  const state: EquipState = choice.itemId ? equipState(choice.itemId, undefined, owned) : 'free';
  const wearable = state === 'free' || state === 'preview';
  const status = worn ? 'Getragen' : wearable ? 'Tragen' : lockLabel(state, choice.itemId ?? '');
  const label = choice.itemId ? saleLabel(choice.itemId) : '';
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      className={`lc-fach${worn ? ' is-worn' : ''}${wearable ? '' : ' is-locked'}`}
      data-qa={`equip-${slot}-${choice.value ?? 'default'}`}
      onClick={onTry}
    >
      {choice.exhibit}
      <span className="lc-fach-text">
        <span className="lc-fach-name">
          {choice.name}
          {label && <span className="lc-fach-price">{label}</span>}
        </span>
        <span className={`lc-fach-status${worn ? ' is-worn' : ''}`}>
          {worn && <HudIcon name="check" size={14} stroke={2.2} />}
          {status}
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
    feel('step');
    onChange(ids);
    setSlot((slot + 1) % EMOTE_BAR_SIZE);
  };
  return (
    <>
      <h3 className="lc-shelf-title">Sticker</h3>
      <p className="lc-shelf-note">Tipp auf einen Platz und dann auf den Sticker, der dorthin soll.</p>
      <div
        className="lc-emote-bar"
        role="radiogroup"
        aria-label="Plätze der Sticker-Leiste"
        data-qa="emote-bar"
        onKeyDown={radioKeys}
        // Where the mark under the chosen place lies: in one row on wide screens, in two rows of four on phones.
        style={{ '--pick': slot, '--pick-col': slot % 4, '--pick-row': Math.floor(slot / 4) } as CSSProperties}
      >
        <span className="lc-emote-mark" aria-hidden />
        {bar.map((s, i) => (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={slot === i}
            tabIndex={slot === i ? 0 : -1}
            className={`lc-emote-slot${slot === i ? ' is-picked' : ''}`}
            data-qa={`emote-slot-${i}`}
            onClick={() => {
              if (slot !== i) feel('step');
              setSlot(i);
            }}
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
 * Sets: one theme, several pieces, 20 to 40 % below their single prices (the only way small pieces will be sold).
 * Nothing is bought yet; a tap on the row opens the try-on, "Anlegen" wears every piece that can be worn today.
 */
function SetShelf({ loadout, onTry }: {
  loadout: CosmeticLoadout;
  onTry: (target: TryTarget) => void;
}) {
  const sets: readonly Bundle[] = bundles.filter((b) => b.kind === 'set' && isComplete(bundleItems(b.id)));
  if (sets.length === 0) return null;
  return (
    <>
      <h3 className="lc-shelf-title">Sets</h3>
      <ul className="lc-sets" data-qa="shop-sets">
        {sets.map((b) => {
          const parts = b.entries.map((e) => {
            const pack = bundles.find((x) => x.id === e);
            return pack ? `${pack.nameDe} (${pack.entries.length})` : catalogItem(e)?.nameDe ?? e;
          });
          const wait = setWait(b);
          const worn = setWorn(loadout, b.id);
          const on = !wait && !!worn;
          return (
            <li key={b.id} className={`lc-set-row is-tappable${on ? ' is-worn' : ''}`} data-qa={`set-${b.id}`}>
              <button
                type="button"
                className="lc-bundle-name lc-row-open"
                aria-haspopup="dialog"
                data-qa={`set-open-${b.id}`}
                onClick={() => onTry({ kind: 'set', id: b.id })}
              >
                {b.nameDe}
              </button>
              <span className="lc-set-parts">{listNames(parts)}</span>
              <span className="lc-set-price">
                <Qty value={eurNumber(b.priceCents)} unit="€" />
              </span>
              <button
                type="button"
                className={`lc-set-wear${on ? ' is-worn' : ''}`}
                data-qa={`set-wear-${b.id}`}
                disabled={!!(wait ?? worn)}
                onClick={() => {
                  feel('done');
                  wearSet(loadout, b.id);
                }}
              >
                {on && <HudIcon name="check" size={14} stroke={2.2} />}
                {wait ?? worn ?? 'Anlegen'}
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** Next season: when it runs and what can be bought then. */
function SeasonNote() {
  const season = seasons[0];
  const buy = catalog.filter((i) => i.season === season.id && i.sources.includes('purchase') && isComplete([i.id])).map((i) => i.nameDe);
  const from = new Date(season.startsAt);
  const to = new Date(Date.parse(season.endsAt) - 1);
  const day = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  return (
    <p className="lc-season-note" data-qa="season-note">
      <span className="lc-season-name">{season.nameDe}</span>
      <span>
        {day.format(from)} bis {day.format(to)}. Zu kaufen, solange sie läuft: {buy.join(', ')}.
        Saison-Stücke kommen nach einem Jahr wieder.
      </span>
    </p>
  );
}

/**
 * Atelier: everything a player can wear (card back, stool frame, sticker tray, throw motif, badge, title, floor, table).
 * Only pieces with a picture, and sets of which every piece has one. Nothing can be bought yet. Finished purchasable items are free to wear during the preview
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
          <p className="lc-sheet-sub">Was du trägst, sieht jeder am Tisch. Nur den Boden siehst du allein. Im Moment ist hier alles kostenlos.</p>
        </div>
      </header>

      <Shelf title="Kartenrücken" slot="deck" choices={DECKS} worn={loadout.deck} owned={owned} onTry={setTarget} />
      <h3 className="lc-shelf-title">Kartenfarben</h3>
      <p className="lc-shelf-note">Die siehst nur du.</p>
      <div className="lc-suit-colors"><SuitColorChoice /></div>
      <Shelf
        title="Tische" note="So sieht jeder Tisch aus, den du erstellst."
        slot="tableSkin" choices={TABLES} worn={loadout.tableSkin} owned={owned} onTry={setTarget}
      />
      <Shelf title="Liga-Rand" note="Erreichst du eine Liga, gehört dir ihr Rand für immer." slot="rim" choices={RIMS} worn={loadout.rim} owned={owned} onTry={setTarget} />
      <Shelf title="Hocker-Rahmen" slot="frame" choices={FRAMES} worn={loadout.frame} owned={owned} onTry={setTarget} />
      <Shelf title="Chip-Set" slot="chips" choices={CHIPSETS} worn={loadout.chips} owned={owned} onTry={setTarget} />
      <Shelf title="Gewinn-Moment" note="Läuft nach einem Showdown oder bei einem Pot ab 20 Big Blinds." slot="win" choices={WINS} worn={loadout.win} owned={owned} onTry={setTarget} />
      <div className="lc-switch-row">
        <span id="fx-others-label">Gewinn-Momente der anderen dezent zeigen</span>
        <KyotoSwitch
          checked={othersFx === 'subtle'}
          onChange={(on) => setOthersFx(on ? 'subtle' : 'full')}
          aria-labelledby="fx-others-label"
        />
      </div>
      <EmoteShelf chosen={loadout.emotes} onChange={(ids) => wear({ emotes: ids })} />
      <Shelf title="Wurf" note="Werfen darfst du nach einer bitteren Hand." slot="throw" choices={THROWS} worn={loadout.throw} owned={owned} onTry={setTarget} small />
      <Shelf title="Abzeichen am Hocker" slot="badge" choices={BADGES} worn={loadout.badge} owned={owned} onTry={setTarget} small />
      <Shelf title="Titel über dem Namen" slot="title" choices={TITLES} worn={loadout.title} owned={owned} onTry={setTarget} small />
      <Shelf title="Boden um den Tisch" slot="background" choices={FLOORS} worn={loadout.background} owned={owned} onTry={setTarget} />

      <SetShelf loadout={loadout} onTry={setTarget} />
      <SeasonNote />

      <AtelierTryOn spec={spec} onClose={close} />
    </section>
  );
}
