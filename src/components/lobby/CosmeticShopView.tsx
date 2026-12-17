import { useEffect, useRef, useState } from 'react';
import { SHOP_CATALOG, SHOP_CATEGORY_LABEL, type ShopItem } from '../../shop/catalog';
import { buildStageColumns } from './stageScene';
import ChipStack from '../table/ChipStack';
import { fmtInt } from '../competitive/format';
import Qty from './Qty';

/** Three staggered clay columns for the chip showcase (ivory, copper-graded, hinoki tan). */
const SHOWCASE_CHIPS = buildStageColumns([1, 5, 1000], [4, 6, 3]);

/**
 * One exhibit, staged only from rendered game assets: the real card back, a cut of the real table sprite, the real
 * ChipStack and real sumi stickers. Finishes are colour grades (CSS filters) on those assets, never new drawings.
 */
function Exhibit({ item }: { item: ShopItem }) {
  const [first, second] = item.previewAssets;
  switch (item.previewKey) {
    case 'kintsugi-back':
      return (
        <span className="lc-exhibit lc-exhibit--back">
          <span className="lc-exhibit-card">
            <img src={first} alt="" draggable={false} />
            <span className="lc-kintsugi" />
          </span>
        </span>
      );
    case 'kuro-table':
      return (
        <span className="lc-exhibit lc-exhibit--table">
          <span className="lc-exhibit-table">
            <img className="lc-exhibit-wood" src={first} alt="" draggable={false} />
            <img className="lc-exhibit-felt" src={first} alt="" draggable={false} />
          </span>
        </span>
      );
    case 'ivory-copper-chips':
      return (
        <span className="lc-exhibit lc-exhibit--chips">
          <span className="lc-exhibit-chips">
            <ChipStack amount={0} variant="playerStack" columns={SHOWCASE_CHIPS} />
          </span>
        </span>
      );
    case 'sumi-stickers':
      return (
        <span className="lc-exhibit lc-exhibit--stickers">
          <img className="lc-exhibit-sticker is-back" src={first} alt="" draggable={false} />
          <img className="lc-exhibit-sticker is-front" src={second} alt="" draggable={false} />
        </span>
      );
  }
}

/**
 * Atelier & Shop: four open display compartments over the dimmed room, divided only by vertical hairlines (no
 * cards, no plinth boxes, no spot gradients). Nothing is for sale yet; every compartment shows its planned coin price
 * and "Bald", and a click answers with one calm line instead of a dead end.
 */
export default function CosmeticShopView({ coins }: { coins: number }) {
  const [opened, setOpened] = useState<string | null>(null);
  const openedItem = SHOP_CATALOG.find((i) => i.id === opened) ?? null;
  const openRef = useRef<HTMLButtonElement>(null);
  // An opened compartment grows on phones: keep the whole exhibit inside the visible part of the list.
  useEffect(() => {
    if (!opened) return;
    const id = requestAnimationFrame(() => openRef.current?.scrollIntoView({ block: 'nearest' }));
    return () => cancelAnimationFrame(id);
  }, [opened]);

  return (
    <section className="lc-sheet lc-shop" data-qa="shop" aria-label="Shop">
      <header className="lc-sheet-head">
        <div className="lc-sheet-heading">
          <h2 className="lc-sheet-title">Atelier & Shop</h2>
          <p className="lc-sheet-sub">Tische, Kartenrücken, Chips und Sticker für deinen Club.</p>
        </div>
        <div className="lc-wallet">
          <p className="lc-wallet-coins">
            <img src="/assets/ui/icons/coin.svg" width={18} height={18} alt="" draggable={false} />
            <Qty value={fmtInt(coins)} unit="Coins" qa="shop-coins" />
          </p>
          <p className="lc-wallet-note">Bald verfügbar</p>
        </div>
      </header>

      <div className="lc-vitrine">
        {SHOP_CATALOG.map((item) => (
          <button
            type="button"
            key={item.id}
            className={`lc-fach${opened === item.id ? ' is-open' : ''}`}
            data-qa={`shop-item-${item.id}`}
            aria-pressed={opened === item.id}
            ref={opened === item.id ? openRef : undefined}
            onClick={() => setOpened((cur) => (cur === item.id ? null : item.id))}
          >
            <Exhibit item={item} />
            <span className="lc-fach-text">
              <span className="lc-fach-category">{SHOP_CATEGORY_LABEL[item.category]}</span>
              <span className="lc-fach-name">{item.name}</span>
              <span className="lc-fach-foot">
                <span className="lc-fach-price">
                  <img src="/assets/ui/icons/coin.svg" width={13} height={13} alt="Coins" draggable={false} />
                  <span className="lc-num">{fmtInt(item.coinPrice)}</span>
                </span>
                <span className="lc-fach-status">Bald</span>
              </span>
            </span>
          </button>
        ))}
      </div>

      <p className={`lc-shop-foot${openedItem ? ' is-shown' : ''}`} role="status" aria-live="polite" data-qa="shop-preview-note">
        {openedItem ? (
          <>
            {SHOP_CATEGORY_LABEL[openedItem.category]} · {openedItem.name}: Vorschau · Coins werden über Season-Meilensteine verdient
          </>
        ) : (
          'Fach antippen für die Vorschau'
        )}
      </p>
    </section>
  );
}
