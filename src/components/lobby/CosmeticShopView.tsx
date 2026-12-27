import { useId, useState, type ReactNode } from 'react';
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
import { useOneStop } from '../../hooks/useOneStop';
import SuitColorChoice from '../common/SuitColorChoice';
import Button from '../ui/Button';
import Choice from '../ui/Choice';
import Icon from '../ui/Icon';
import { KyotoSwitchRow } from '../ui/KyotoSwitch';
import Tag from '../ui/Tag';
import AtelierSeat from './AtelierSeat';
import AtelierTryOn from './AtelierTryOn';
import { lockLabel, seasonDays, setTerms, setWait, setWorn } from './atelierLabels';
import { BADGES, CHIPSETS, DECKS, FLOORS, FRAMES, RIMS, TABLES, THROWS, TITLES, WINS, pieceThumb, type Choice as Piece } from './atelierPieces';
import { buildTryOn, wearSet, type TryTarget } from './atelierTryOnSpec';

/** One part of the Atelier: its name, one quiet sentence, what lies there. For the keyboard a shelf is one stop (useOneStop). */
function Shelf({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section className="at-shelf" role="group" aria-labelledby={id}>
      <header className="at-shelf-head">
        <h2 className="ui-heading" id={id}>{title}</h2>
        {note && <p className="at-shelf-note">{note}</p>}
      </header>
      {children}
    </section>
  );
}

/** One piece, large and without a frame. A tap opens the try-on, also for a piece that cannot be worn yet. */
function PieceButton({ slot, piece, worn, owned, onTry, tabIndex }: { slot: string; piece: Piece; worn: boolean; owned: readonly string[]; onTry: () => void; tabIndex: number }) {
  const state: EquipState = piece.itemId ? equipState(piece.itemId, undefined, owned) : 'free';
  const locked = state !== 'free' && state !== 'preview';
  const earned = state === 'free' && !!piece.itemId && !catalogItem(piece.itemId)?.isFreeBase;
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      className={`at-piece${worn ? ' is-worn' : ''}${locked ? ' is-locked' : ''}`}
      data-qa={`equip-${slot}-${piece.value ?? 'default'}`}
      tabIndex={tabIndex}
      onClick={onTry}
    >
      {piece.exhibit}
      <span className="at-piece-name">{piece.name}</span>
      {worn ? (
        <Tag tone="good" icon="check" className="at-piece-state">Angelegt</Tag>
      ) : locked ? (
        <span className="at-piece-state"><Icon name="lock" size={16} />{lockLabel(state, piece.itemId ?? '')}</span>
      ) : (
        earned && <span className="at-piece-state">Gehört dir</span>
      )}
    </button>
  );
}

/** The pieces of one slot side by side; on a phone the row is pushed with the finger. */
function Pieces({ slot, pieces, worn, owned, onTry, wide }: {
  slot: keyof CosmeticLoadout;
  pieces: readonly Piece[];
  worn: string | undefined;
  /** Earned pieces of this account. */
  owned: readonly string[];
  onTry: (target: TryTarget) => void;
  /** Wide pictures: tables and floors. */
  wide?: boolean;
}) {
  const { row, stop } = useOneStop(Math.max(0, pieces.findIndex((p) => p.value === worn)));
  return (
    <div className={`at-row${wide ? ' is-wide' : ''}`} {...row}>
      {pieces.map((p, i) => (
        <PieceButton key={p.value ?? 'default'} {...stop(i)} slot={slot} piece={p} worn={worn === p.value} owned={owned} onTry={() => onTry({ kind: 'item', slot, choice: p })} />
      ))}
    </div>
  );
}

const PLACES = Array.from({ length: EMOTE_BAR_SIZE }, (_, i) => i);

/**
 * The own eight stickers on top, all stickers below. Pick a place, then a sticker; a sticker that already sits
 * elsewhere swaps places. The tray always holds eight (menu geometry, keys 1-8).
 */
function StickerShelf({ chosen, onChange }: { chosen: string[] | undefined; onChange: (ids: string[]) => void }) {
  const bar = emoteBar(chosen);
  const [slot, setSlot] = useState(0);
  const { row, stop } = useOneStop();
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
    <Shelf title="Sticker" note="Acht nimmst du mit an den Tisch. Wähle einen Platz, dann den Sticker dafür.">
      <div data-qa="emote-bar">
        <Choice
          className="at-bar"
          label="Plätze deiner Sticker"
          value={slot}
          onChange={setSlot}
          options={PLACES.map((i) => ({
            value: i,
            label: <img src={bar[i].src} width={48} height={48} alt={bar[i].label} draggable={false} />,
            note: i + 1,
            qa: `emote-slot-${i}`,
          }))}
        />
      </div>
      <div className="at-pool" data-qa="emote-pool" {...row}>
        {STICKERS.map((s, i) => {
          const usable = canUseSticker(s.id);
          const inBar = bar.some((b) => b.id === s.id);
          return (
            <button
              key={s.id}
              type="button"
              className={`at-sticker${inBar ? ' is-in' : ''}${usable ? '' : ' is-locked'}`}
              aria-disabled={!usable}
              data-qa={`emote-${s.id}`}
              {...stop(i)}
              onClick={() => put(s)}
            >
              <img src={s.src} width={64} height={64} alt="" draggable={false} />
              <span className="at-sticker-name">{s.label}</span>
              {inBar ? (
                <span className="at-piece-state is-in"><Icon name="check" size={16} />Dabei</span>
              ) : (
                !usable && <span className="at-piece-state"><Icon name="lock" size={16} />{lockLabel(s.itemId ? equipState(s.itemId) : 'soon', s.itemId ?? '')}</span>
              )}
            </button>
          );
        })}
      </div>
    </Shelf>
  );
}

const SETS: readonly Bundle[] = bundles.filter((b) => b.kind === 'set' && isComplete(bundleItems(b.id)));

/** One theme, several pieces. A tap on the set opens the try-on, "Set anlegen" wears every piece that can be worn today. */
function SetCard({ set, loadout, onTry, stops }: { set: Bundle; loadout: CosmeticLoadout; onTry: () => void; stops: ReadonlyArray<{ tabIndex: number }> }) {
  const items = bundleItems(set.id);
  const wait = setWait(set);
  const worn = wait ? null : setWorn(loadout, set.id);
  return (
    <li className="at-set" data-qa={`set-${set.id}`}>
      <button type="button" className="at-set-open" aria-haspopup="dialog" data-qa={`set-open-${set.id}`} {...stops[0]} onClick={onTry}>
        <span className="at-set-things">
          {items.map((id) => <span key={id} className="at-thumb">{pieceThumb(id)}</span>)}
        </span>
        <span className="at-set-name">{set.nameDe}</span>
        <span className="at-set-terms">{items.length} Stücke. {setTerms(set)}</span>
      </button>
      <Button data-qa={`set-wear-${set.id}`} aria-label={wait ?? worn ? undefined : `Set anlegen: ${set.nameDe}`} {...stops[1]} icon={wait ? 'lock' : worn ? 'check' : undefined} disabled={!!(wait ?? worn)} onClick={() => wearSet(loadout, set.id)}>
        {wait ?? worn ?? 'Set anlegen'}
      </Button>
    </li>
  );
}

/** All sets: with the keyboard the arrows go from set to set and from its picture to its button. */
function Sets({ loadout, onTry }: { loadout: CosmeticLoadout; onTry: (target: TryTarget) => void }) {
  const { row, stop } = useOneStop();
  return (
    <ul className="at-sets" data-qa="shop-sets" {...row}>
      {SETS.map((b, i) => <SetCard key={b.id} set={b} loadout={loadout} stops={[stop(2 * i), stop(2 * i + 1)]} onTry={() => onTry({ kind: 'set', id: b.id })} />)}
    </ul>
  );
}

/** Next season: when it runs and what can be bought then. */
function SeasonNote() {
  const season = seasons[0];
  const buy = catalog.filter((i) => i.season === season.id && i.sources.includes('purchase') && isComplete([i.id])).map((i) => i.nameDe);
  return (
    <p className="ui-text is-soft" data-qa="season-note">
      Die Saison {season.nameDe} läuft vom {seasonDays(season)}. Nur dann gibt es {buy.join(', ')}. Nach einem Jahr kommt die Saison wieder.
    </p>
  );
}

/**
 * Atelier: everything a player can wear, on the floor of the club without frames, above it the own seat with all of it
 * on. Only pieces with a picture, and sets of which every piece has one. Nothing can be bought yet: finished pieces are
 * free during the preview, said once at the top; pass, season, milestone and league pieces stay locked until they are
 * earned (`owned`). The choice is stored on this device and sent to the table on join (and live while seated), where
 * the server checks it again. The floor stays in the own view.
 */
export default function CosmeticShopView({ owned }: { owned: readonly string[] }) {
  const loadout = useLoadout();
  const othersFx = useOthersFx();
  const wear = (patch: Partial<CosmeticLoadout>) => setLoadout({ ...loadout, ...patch });
  const [target, setTarget] = useState<TryTarget | null>(null);
  const close = () => setTarget(null);
  // The seat in the head remembers what it wore before, so only the piece that is new is put on.
  const [seat, setSeat] = useState({ look: loadout, from: loadout });
  if (seat.look !== loadout) setSeat({ look: loadout, from: seat.look });
  const spec = target ? buildTryOn(target, loadout, owned, { wear, close }) : null;
  const shelf = (slot: keyof CosmeticLoadout, pieces: readonly Piece[], wide?: boolean) => (
    <Pieces slot={slot} pieces={pieces} worn={loadout[slot] as string | undefined} owned={owned} onTry={setTarget} wide={wide} />
  );

  return (
    <section className="lc-sheet lc-shop" data-qa="shop" aria-label="Atelier">
      <header className="at-head">
        <div className="lc-sheet-heading">
          <h1 className="lc-sheet-title">Atelier</h1>
          <p className="lc-sheet-sub">Such dir aus, wie du am Tisch aussiehst. Tippe ein Stück an, dann siehst du es an deinem Platz.</p>
          <p className="at-free"><Icon name="gift" size={20} />Alles ohne Schloss kostet gerade nichts. Zieh an, was dir gefällt.</p>
        </div>
        <AtelierSeat look={seat.look} from={seat.from} label="Dein Platz, wie ihn alle am Tisch sehen" />
      </header>

      <Shelf title="Kartenrücken" note="So liegen deine Karten vor den anderen.">{shelf('deck', DECKS)}</Shelf>
      <Shelf title="Kartenfarben" note="Die siehst nur du."><div className="at-suits"><SuitColorChoice /></div></Shelf>
      <Shelf title="Tische" note="Den Tisch sehen alle, wenn du ihn erstellst.">{shelf('tableSkin', TABLES, true)}</Shelf>
      <Shelf title="Liga-Rand" note="Den verdienst du dir mit Ranking Points. Er bleibt dir für immer.">{shelf('rim', RIMS)}</Shelf>
      <Shelf title="Rahmen" note="Ein Ring um deinen Namen.">{shelf('frame', FRAMES)}</Shelf>
      <Shelf title="Chip-Set" note="Deine Chips, für alle am Tisch zu sehen.">{shelf('chips', CHIPSETS)}</Shelf>
      <Shelf title="Gewinn-Moment" note="Läuft an deinem Platz, wenn du einen Showdown oder einen großen Pot gewinnst.">
        {shelf('win', WINS)}
        <div className="at-switch">
          <KyotoSwitchRow label="Gewinn-Momente der anderen dezent zeigen" checked={othersFx === 'subtle'} onChange={(on) => setOthersFx(on ? 'subtle' : 'full')} />
        </div>
      </Shelf>
      <StickerShelf chosen={loadout.emotes} onChange={(ids) => wear({ emotes: ids })} />
      <Shelf title="Wurf" note="Werfen darfst du nach einer bitteren Hand.">{shelf('throw', THROWS)}</Shelf>
      <Shelf title="Abzeichen" note="Steckt oben an deinem Platz.">{shelf('badge', BADGES)}</Shelf>
      <Shelf title="Titel" note="Steht über deinem Namen.">{shelf('title', TITLES)}</Shelf>
      <Shelf title="Boden" note="Den Boden um den Tisch siehst nur du.">{shelf('background', FLOORS, true)}</Shelf>
      {SETS.length > 0 && (
        <Shelf title="Sets" note="Ein Thema, mehrere Stücke, später günstiger als einzeln.">
          <Sets loadout={loadout} onTry={setTarget} />
        </Shelf>
      )}
      <SeasonNote />
      <AtelierTryOn spec={spec} onClose={close} />
    </section>
  );
}
