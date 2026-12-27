/** Every piece of the Atelier with its picture, shelf by shelf. */
import { useState, type ReactNode } from 'react';
import type { RankId } from '../../../shared/competitive/tiers';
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
import LeagueSeal from '../challenges/LeagueSeal';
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
  <span className="at-look">
    <img className="at-card" src={src} width={140} height={196} alt="" draggable={false} />
  </span>
);
/** The own seat from above, with what lies on it. */
const seatExhibit = (over?: ReactNode) => (
  <span className="at-look">
    <span className="at-stool">
      <img src={STOOL_SRC} alt="" draggable={false} />
      {over}
    </span>
  </span>
);
/** A league rim with the sign of its league, as Challenges and the Rangliste show it. */
const rimExhibit = (rim: RimId) => (
  <span className="at-look">
    <LeagueSeal league={rim.slice('rim_'.length) as RankId} />
  </span>
);
/** The real ChipStack with the set's glaze (three columns of the player's stack). */
const EXHIBIT_STACK = buildStackPile(1625, tableChips(5, 10), 2);
const chipExhibit = (skin?: ChipSkinId) => (
  <span className="at-look">
    <span className="at-chips">
      <ChipStack variant="playerStack" columns={EXHIBIT_STACK} skin={skin} />
    </span>
  </span>
);
/** Rest state of each win moment (the effect's own art), shown on the stool; a hover plays the effect again. */
const WIN_REST_SRC: Record<WinEffectId, string> = {
  win_sakura_wind: '/assets/fx/win-sakura-rest.svg',
  win_ink_stroke: '/assets/fx/win-ink-enso.svg',
  win_gold_seam: '/assets/fx/win-gold-seam.svg',
};
function WinExhibit({ effect }: { effect: WinEffectId }) {
  const [play, setPlay] = useState(0);
  return (
    <span className="at-look" onMouseEnter={() => setPlay((n) => n + 1)}>
      <span className="at-stool">
        <img src={STOOL_SRC} alt="" draggable={false} />
        {play === 0 ? (
          <img className="at-over" src={WIN_REST_SRC[effect]} alt="" draggable={false} />
        ) : (
          <WinMoment key={play} effect={effect} delay={0} seed={play} subtle={false} />
        )}
      </span>
    </span>
  );
}
const objectExhibit = (src: string) => (
  <span className="at-look">
    <img className="at-thing" src={src} alt="" draggable={false} />
  </span>
);
/** A title on the seat: the title large, so it can be read in every size of the picture, the name small below it. */
const titleOnSeat = (title: string | undefined, name?: string) => (
  <span className={`at-seat-text on-ivory${title ? ' is-title' : ''}`}>
    {title && <span className="at-seat-title">{title}</span>}
    {name && <span className="at-seat-name">{name}</span>}
  </span>
);
const titleExhibit = (title?: string) => seatExhibit(titleOnSeat(title, 'Dein Name'));
const floorExhibit = (src: string) => (
  <span className="at-look">
    <img className="at-floor" src={src} alt="" draggable={false} />
  </span>
);
/** The whole table from above, as it stands in the room. */
const tableExhibit = (id: TableSkinId) => (
  <span className="at-look">
    <img className="at-table" src={tableArt(id).full} width={1920} height={924} alt="" draggable={false} />
  </span>
);

export const DECKS: Choice[] = [
  { value: undefined, itemId: undefined, name: 'Indigo-Raute', exhibit: cardExhibit(CARD_BACK_SRC) },
  ...DECK_IDS.map((id) => catalogChoice(id, id, cardExhibit(DECK_BACK_SRC[id]))),
];
export const RIMS: Choice[] = [
  { value: undefined, itemId: undefined, name: 'Ahorn', exhibit: seatExhibit() },
  ...RIM_IDS.map((id) => catalogChoice(id, id, rimExhibit(id))),
];
export const FRAMES: Choice[] = [
  { value: undefined, itemId: undefined, name: 'Ohne Rahmen', exhibit: seatExhibit() },
  ...FRAME_IDS.map((id) => catalogChoice(id, id, seatExhibit(<span className="at-ring" data-finish={id} />))),
];
export const THROWS: Choice[] = THROW_IDS.map((id) =>
  id === 'tomato'
    ? { value: undefined, itemId: undefined, name: 'Washi-Tomate', exhibit: objectExhibit(THROW_ART.tomato.flight) }
    : catalogChoice(id, throwItemId(id), objectExhibit(THROW_ART[id].flight)),
);
export const BADGES: Choice[] = [
  { value: undefined, itemId: undefined, name: 'Ohne Abzeichen', exhibit: seatExhibit() },
  ...BADGE_IDS.map((id) => catalogChoice(id, id, objectExhibit(BADGE_SRC[id]))),
];
export const TITLES: Choice[] = [
  { value: undefined, itemId: undefined, name: 'Ohne Titel', exhibit: titleExhibit() },
  ...TITLE_IDS.map((id) => catalogChoice(id, id, titleExhibit(catalogItem(id)?.nameDe))),
];
export const CHIPSETS: Choice[] = [
  { value: undefined, itemId: undefined, name: 'Ton, natur', exhibit: chipExhibit() },
  ...CHIP_SKIN_IDS.map((id) => catalogChoice(id, id, chipExhibit(id))),
];
export const WINS: Choice[] = [
  { value: undefined, itemId: undefined, name: 'Ohne Moment', exhibit: seatExhibit() },
  ...WIN_IDS.map((id) => catalogChoice(id, id, <WinExhibit effect={id} />)),
];
export const FLOORS: Choice[] = [
  { value: undefined, itemId: undefined, name: 'Petrol', exhibit: floorExhibit(STONE_SRC) },
  ...BACKGROUND_IDS.map((id) => catalogChoice(id, id, floorExhibit(BACKGROUND_SRC[id]))),
];

export const TABLES: Choice[] = TABLE_SKIN_IDS.map((id) => {
  const choice = catalogChoice(id, id, tableExhibit(id));
  return id === DEFAULT_TABLE_SKIN ? { ...choice, value: undefined, itemId: undefined } : choice;
});

/** Small picture of a piece, for the sets and the try-on list (null: art still to come). */
export function pieceThumb(id: string): ReactNode {
  const item = catalogItem(id);
  if (!item) return null;
  const stool = (over?: ReactNode, rim?: RimId) => (
    <span className="at-mini">
      <img src={stoolSrc(rim)} alt="" draggable={false} />
      {over}
    </span>
  );
  switch (item.category) {
    case 'deck': return (DECK_IDS as readonly string[]).includes(id) ? <img src={DECK_BACK_SRC[id as DeckId]} alt="" /> : null;
    case 'title': return stool(titleOnSeat(item.nameDe));
    case 'rim': return stool(undefined, id as RimId);
    case 'frame': return (FRAME_IDS as readonly string[]).includes(id) ? stool(<span className="at-ring" data-finish={id} />) : null;
    case 'chips': return (CHIP_SKIN_IDS as readonly string[]).includes(id) ? (
      <span className="at-mini">
        <img src="/assets/chips/clay-25.webp" alt="" />
        <img src={CHIP_SKIN_SRC[id as ChipSkinId]} alt="" />
      </span>
    ) : null;
    case 'win': return (WIN_IDS as readonly string[]).includes(id) ? stool(<img className="at-over" src={WIN_REST_SRC[id as WinEffectId]} alt="" />) : null;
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
