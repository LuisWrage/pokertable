import { CARD_BACK_SRC, STONE_SRC } from '../../../shared/config/assets';
import { BACKGROUND_SRC, BADGE_SRC, DECK_BACK_SRC, THROW_ART, catalogItem, stoolSrc, tableArt, type CosmeticLoadout } from '../../../shared/cosmetics/loadout';
import { betSeed, buildStackPile, pileColumns, tableChips } from '../../utils/chipBreakdown';
import ChipStack from '../table/ChipStack';
import WinMoment from '../table/WinMoment';

const BET = pileColumns({ 100: 1, 5: 4 }, { columns: 2, perColumn: 6 }, betSeed(2));
const STACK = buildStackPile(1625, tableChips(5, 10), 2);

interface Props {
  look: CosmeticLoadout;
  /** What was worn before: a piece that differs from it snaps into its place. */
  from: CosmeticLoadout;
  /** Counts up: every new number plays the win moment and the throw again. */
  play?: number;
  win?: boolean;
  thrown?: boolean;
  /** A tap on the picture plays it again. */
  onReplay?: () => void;
  label: string;
  qa?: string;
}

/**
 * The own seat as it stands at the table: floor, the table rail, two hole cards, the chip stack and a bet, the stool
 * with rim, frame, badge, title and name. Everything is sized in the width of the picture; a lower picture shows less
 * of the table, the seat stays.
 */
export default function AtelierSeat({ look, from, play = 0, win = false, thrown = false, onReplay, label, qa }: Props) {
  const back = look.deck ? DECK_BACK_SRC[look.deck] : CARD_BACK_SRC;
  const floor = look.background ? BACKGROUND_SRC[look.background] : STONE_SRC;
  const art = THROW_ART[look.throw ?? 'tomato'];
  const title = look.title ? catalogItem(look.title)?.nameDe : undefined;
  // Keyed by the piece, so every new one arrives once.
  const id = (slot: keyof CosmeticLoadout) => `${slot}-${String(look[slot] ?? '')}`;
  const isNew = (slot: keyof CosmeticLoadout) => look[slot] !== from[slot] || undefined;
  return (
    <div className={`at-stage${onReplay ? ' can-replay' : ''}`} onClick={onReplay} role="img" aria-label={label} data-qa={qa}>
      <div className="at-room">
        <img key={id('background')} data-new={isNew('background')} className="at-room-floor" src={floor} alt="" draggable={false} />
        <img key={id('tableSkin')} data-new={isNew('tableSkin')} className="at-room-table" src={tableArt(look.tableSkin).full} alt="" draggable={false} />
        <span key={id('deck')} data-new={isNew('deck')} className="at-room-cards">
          <img src={back} alt="" draggable={false} />
          <img src={back} alt="" draggable={false} />
        </span>
        <span className="at-chips at-room-bet">
          <span key={id('chips')} data-new={isNew('chips')} className="at-put"><ChipStack variant="streetBet" columns={BET} skin={look.chips} /></span>
        </span>
        <span className="at-chips at-room-stack">
          <span key={id('chips')} data-new={isNew('chips')} className="at-put"><ChipStack variant="playerStack" columns={STACK} skin={look.chips} /></span>
        </span>
        <span className="at-room-stool">
          <img key={id('rim')} data-new={isNew('rim')} className="at-over" src={stoolSrc(look.rim)} alt="" draggable={false} />
          {look.frame && <span key={id('frame')} data-new={isNew('frame')} className="at-ring" data-finish={look.frame} />}
          <span className="at-seat-text on-ivory">
            {title && <span key={id('title')} data-new={isNew('title')} className="at-seat-title">{title}</span>}
            <span className="at-seat-name">Du</span>
            <span className="at-seat-stack">1.625</span>
          </span>
          {look.badge && <img key={id('badge')} data-new={isNew('badge')} className="at-room-badge" src={BADGE_SRC[look.badge]} alt="" draggable={false} />}
          {win && look.win && <WinMoment key={`w${play}`} effect={look.win} delay={0.15} seed={play} subtle={false} />}
          {thrown && (
            <span key={`t${play}`} className="at-room-throw" aria-hidden>
              <img className="at-room-flight" src={art.flight} alt="" draggable={false} />
              <img className="at-room-impact" src={art.impact} alt="" draggable={false} />
            </span>
          )}
        </span>
      </div>
    </div>
  );
}
