import { CARD_BACK_SRC } from '../../config/assets';
import { catalog } from '../../config/catalog.config';
import {
  DECK_BACK_SRC,
  DECK_IDS,
  FRAME_IDS,
  catalogItem,
  equipState,
  type CosmeticLoadout,
  type DeckId,
  type EquipState,
  type FrameId,
} from '../../cosmetics/loadout';
import { setLoadout, useLoadout } from '../../cosmetics/loadoutStore';
import Qty from './Qty';

const STOOL_SRC = '/assets/raster/stool-topdown.webp';

const CATEGORY_LABEL: Record<string, string> = {
  emote: 'Emote',
  throw: 'Wurf',
  deck: 'Kartenrücken',
  frame: 'Hocker-Rahmen',
  background: 'Hintergrund',
  badge: 'Abzeichen',
  title: 'Titel',
};

const eur = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });

const eurNum = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const eurNumber = (cents: number) => eurNum.format(cents / 100);

function priceLabel(cents: number | null): string {
  if (cents === null) return '';
  return cents === 0 ? 'Gratis' : eur.format(cents / 100);
}

/** What the right end of a row / compartment says about an item that is not worn right now. */
function lockLabel(state: EquipState, id: string): string {
  if (state === 'earned') {
    const src = catalogItem(id)?.sources ?? [];
    if (src.includes('season')) return 'Saison';
    if (src.includes('milestone')) return 'Meilenstein';
    return 'Wochenpass';
  }
  return 'Bald';
}

interface Choice<T extends string> {
  /** undefined = the default look (nothing equipped in this slot). */
  id: T | undefined;
  name: string;
  priceCents: number | null;
  state: EquipState;
}

function choices<T extends string>(ids: readonly T[]): Choice<T>[] {
  return ids.map((id) => {
    const item = catalogItem(id)!;
    return { id, name: item.nameDe, priceCents: item.priceCents, state: equipState(id) };
  });
}

const DECKS: Choice<DeckId>[] = [{ id: undefined, name: 'Indigo-Raute', priceCents: 0, state: 'free' }, ...choices(DECK_IDS)];
const FRAMES: Choice<FrameId>[] = [{ id: undefined, name: 'Ohne Rahmen', priceCents: 0, state: 'free' }, ...choices(FRAME_IDS)];

/** One compartment of a slot: the real asset as exhibit; a click wears it at once (radio semantics per slot). */
function Fach<T extends string>({
  slot,
  choice,
  worn,
  onWear,
  children,
}: {
  slot: string;
  choice: Choice<T>;
  worn: boolean;
  onWear: () => void;
  children: React.ReactNode;
}) {
  const wearable = choice.state === 'free' || choice.state === 'preview';
  const status = worn ? 'Getragen' : wearable ? 'Tragen' : lockLabel(choice.state, choice.id ?? '');
  return (
    <button
      type="button"
      role="radio"
      aria-checked={worn}
      aria-disabled={!wearable}
      className={`lc-fach${worn ? ' is-open' : ''}${wearable ? '' : ' is-locked'}`}
      data-qa={`equip-${slot}-${choice.id ?? 'default'}`}
      onClick={() => wearable && !worn && onWear()}
    >
      {children}
      <span className="lc-fach-text">
        <span className="lc-fach-name">{choice.name}</span>
        <span className="lc-fach-foot">
          <span className="lc-fach-price">
            {choice.state === 'preview' ? (
              <>
                <s>{priceLabel(choice.priceCents)}</s> gratis
              </>
            ) : (
              priceLabel(choice.priceCents)
            )}
          </span>
          <span className={`lc-fach-status${worn ? ' is-worn' : ''}`}>{status}</span>
        </span>
      </span>
    </button>
  );
}

/** Everything in the catalog that cannot be worn yet, as quiet hairline rows (no card grid). */
const LATER = catalog.filter((i) => i.category !== 'deck' && i.category !== 'frame');

/**
 * Atelier: what the player wears at the table (card back, stool frame) plus the planned catalog. Nothing can be
 * bought yet. Finished purchasable items are free to wear during the preview phase; pass, season and milestone
 * items stay locked; items without finished art say "Bald". The choice is stored on this device and sent to the
 * table on join (and live while seated), where the server checks it again.
 */
export default function CosmeticShopView() {
  const loadout = useLoadout();
  const wear = (patch: Partial<CosmeticLoadout>) => setLoadout({ ...loadout, ...patch });

  return (
    <section className="lc-sheet lc-shop" data-qa="shop" aria-label="Atelier">
      <header className="lc-sheet-head">
        <div className="lc-sheet-heading">
          <h2 className="lc-sheet-title">Atelier</h2>
          <p className="lc-sheet-sub">Kartenrücken und Hocker-Rahmen sieht jeder am Tisch. Kaufen kommt später.</p>
        </div>
        <div className="lc-wallet">
          <p className="lc-wallet-note">Vorschau · fertige Stücke gratis tragen</p>
        </div>
      </header>

      <h3 className="lc-shelf-title">Kartenrücken</h3>
      <div className="lc-vitrine lc-vitrine--equip" role="radiogroup" aria-label="Kartenrücken">
        {DECKS.map((c) => (
          <Fach key={c.id ?? 'default'} slot="deck" choice={c} worn={loadout.deck === c.id} onWear={() => wear({ deck: c.id })}>
            <span className="lc-exhibit lc-exhibit--back">
              <span className="lc-exhibit-card">
                <img src={c.id ? DECK_BACK_SRC[c.id] : CARD_BACK_SRC} alt="" draggable={false} />
              </span>
            </span>
          </Fach>
        ))}
      </div>

      <h3 className="lc-shelf-title">Hocker-Rahmen</h3>
      <div className="lc-vitrine lc-vitrine--equip" role="radiogroup" aria-label="Hocker-Rahmen">
        {FRAMES.map((c) => (
          <Fach key={c.id ?? 'default'} slot="frame" choice={c} worn={loadout.frame === c.id} onWear={() => wear({ frame: c.id })}>
            <span className="lc-exhibit lc-exhibit--stool">
              <span className="lc-exhibit-stool">
                <img src={STOOL_SRC} alt="" draggable={false} />
                {c.id && <span className="lc-stool-ring" data-finish={c.id} />}
              </span>
            </span>
          </Fach>
        ))}
      </div>

      <h3 className="lc-shelf-title">Im Katalog</h3>
      <ul className="lc-later" data-qa="shop-later">
        {LATER.map((i) => {
          const s = equipState(i.id);
          return (
            <li key={i.id} className="lc-later-row" data-qa={`shop-item-${i.id}`}>
              <span className="lc-later-cat">{CATEGORY_LABEL[i.category] ?? i.category}</span>
              <span className="lc-later-name">{i.nameDe}</span>
              <span className="lc-later-price">
                {i.priceCents === null ? '' : i.priceCents === 0 ? 'Gratis' : <Qty value={eurNumber(i.priceCents)} unit="€" />}
              </span>
              <span className="lc-later-status">{s === 'free' ? 'Basis' : lockLabel(s, i.id)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
