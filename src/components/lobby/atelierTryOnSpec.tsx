/** What the try-on window shows for a piece or a set. */
import { bundleItems, bundles, type Bundle } from '../../../shared/config/catalog.config';
import { catalogItem, equipBundle, equipState, tryOnLook, type CosmeticLoadout, type EquipState } from '../../../shared/cosmetics/loadout';
import { setLoadout } from '../../cosmetics/loadoutStore';
import type { TryOnSpec } from './AtelierTryOn';
import Qty from './Qty';
import { CATEGORY_LABEL, SLOT_LABEL, eurNumber, itemPrice, lockLabel, lockNote, setWait, setWorn } from './atelierLabels';
import { pieceThumb, type Choice } from './atelierPieces';

/** What the try-on shows: one compartment of a shelf, or a set. */
export type TryTarget =
  | { kind: 'item'; slot: keyof CosmeticLoadout; choice: Choice }
  | { kind: 'set'; id: string };

/** Wears every piece of a set that can be worn today. */
export function wearSet(loadout: CosmeticLoadout, id: string): void {
  setLoadout(equipBundle(loadout, bundleItems(id)).loadout);
}

export function buildTryOn(
  target: TryTarget,
  loadout: CosmeticLoadout,
  owned: readonly string[],
  actions: { wear: (patch: Partial<CosmeticLoadout>) => void; close: () => void },
): TryOnSpec {
  if (target.kind === 'set') {
    const b = bundles.find((x) => x.id === target.id) as Bundle;
    const items = bundleItems(b.id);
    const { look, shown } = tryOnLook(loadout, items);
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
          <Qty value={eurNumber(b.priceCents)} unit="€" />
          <span>für {items.length} Stücke</span>
          {!wait && <span className="is-gold">gratis in der Vorschau</span>}
        </>
      ),
      pieces: items.map((id) => {
        const state = equipState(id);
        return {
          id,
          name: catalogItem(id)?.nameDe ?? id,
          thumb: pieceThumb(id),
          status: state === 'free' || state === 'preview' ? '' : lockLabel(state, id),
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
              actions.wear({ [slot]: choice.value });
              actions.close();
            },
          }
        : { label: lockLabel(state, id ?? ''), enabled: false, run: () => {} },
  };
}
