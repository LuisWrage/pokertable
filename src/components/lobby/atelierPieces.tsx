/** Every piece of the Atelier with its picture, shelf by shelf. */
import { useState, type ReactNode } from 'react';
import { CARD_BACK_SRC, STONE_SRC, STOOL_SRC } from '../../../shared/config/assets';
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
  FRAME_IDS,
  RIM_IDS,
  STICKERS,
  TABLE_SKIN_IDS,
  THROW_ART,
  THROW_IDS,
  TITLE_IDS,
  WIN_IDS,
  catalogItem,
  stoolSrc,
  tableArt,
  throwItemId,
  type BackgroundId,
  type BadgeId,
  type ChipSkinId,
  type DeckId,
  type RimId,
  type TableSkinId,
  type ThrowId,
  type WinEffectId,
} from '../../../shared/cosmetics/loadout';
import { buildStackPile, tableChips } from '../../utils/chipBreakdown';
import ChipStack from '../table/ChipStack';
import WinMoment from '../table/WinMoment';

export interface Choice {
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

export const DECKS: Choice[] = [
  { value: undefined, itemId: undefined, name: 'Indigo-Raute', exhibit: cardExhibit(CARD_BACK_SRC) },
  ...DECK_IDS.map((id) => catalogChoice(id, id, cardExhibit(DECK_BACK_SRC[id]))),
];
export const RIMS: Choice[] = [
  { value: undefined, itemId: undefined, name: 'Hinoki', exhibit: stoolExhibit() },
  ...RIM_IDS.map((id) => catalogChoice(id, id, stoolExhibit(undefined, id))),
];
export const FRAMES: Choice[] = [
  { value: undefined, itemId: undefined, name: 'Ohne Rahmen', exhibit: stoolExhibit() },
  ...FRAME_IDS.map((id) => catalogChoice(id, id, stoolExhibit(id))),
];
export const THROWS: Choice[] = THROW_IDS.map((id) =>
  id === 'tomato'
    ? { value: undefined, itemId: undefined, name: 'Washi-Tomate', exhibit: objectExhibit(THROW_ART.tomato.flight) }
    : catalogChoice(id, throwItemId(id), objectExhibit(THROW_ART[id].flight)),
);
export const BADGES: Choice[] = [
  { value: undefined, itemId: undefined, name: 'Ohne Abzeichen', exhibit: objectExhibit(null, '—') },
  ...BADGE_IDS.map((id) => catalogChoice(id, id, objectExhibit(BADGE_SRC[id]))),
];
export const TITLES: Choice[] = [
  { value: undefined, itemId: undefined, name: 'Ohne Titel', exhibit: objectExhibit(null, '—') },
  ...TITLE_IDS.map((id) => catalogChoice(id, id, titleExhibit(catalogItem(id)?.nameDe ?? ''))),
];
export const CHIPSETS: Choice[] = [
  { value: undefined, itemId: undefined, name: 'Ton, natur', exhibit: chipExhibit() },
  ...CHIP_SKIN_IDS.map((id) => catalogChoice(id, id, chipExhibit(id))),
];
export const WINS: Choice[] = [
  { value: undefined, itemId: undefined, name: 'Ohne', exhibit: <WinExhibit /> },
  ...WIN_IDS.map((id) => catalogChoice(id, id, <WinExhibit effect={id} />)),
];
export const FLOORS: Choice[] = [
  { value: undefined, itemId: undefined, name: 'Basalt', exhibit: floorExhibit(STONE_SRC) },
  ...BACKGROUND_IDS.map((id) => catalogChoice(id, id, floorExhibit(BACKGROUND_SRC[id]))),
];

export const TABLES: Choice[] = TABLE_SKIN_IDS.map((id) => {
  const choice = catalogChoice(id, id, tableExhibit(id));
  return id === DEFAULT_TABLE_SKIN ? { ...choice, value: undefined, itemId: undefined } : choice;
});

/** Small picture of a piece for the try-on list. A title is a word, so the word stands there (null: art still to come). */
export function pieceThumb(id: string): ReactNode {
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
    case 'title': return <span className="lc-try-word">Titel</span>;
    default: return null;
  }
}
