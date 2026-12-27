import { memo, use, useState, type CSSProperties } from 'react';
import { motion } from 'framer-motion';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import type { CardCode } from '../../../shared/types/protocol';
import { CARD_TURN_EASE, REVEAL_TURN_S, WIN_STEP_S } from '../../config/cardMotion';
import { useCardBack } from '../../hooks/useCardBack';
import CardFace from '../common/CardFace';
import { germanCardName } from '../hud/handReadoutText';
import { useHandHighlightMark } from './handHighlightContext';
import { WinOrder } from './showdown';

/**
 * - `lit` / `dim`: the own hand has won, its cards (green, raised) and the rest (dim = in the shade, never see-through)
 * - `sd-hero` / `sd-opp` / `sd-both`: an opponent won the showdown: the winner's hand (red, raised), the beaten own
 *   hand (ivory, lies flat), cards in both hands (red + ivory double frame, raised)
 */
export type CardLook = 'normal' | 'lit' | 'dim' | 'sd-hero' | 'sd-opp' | 'sd-both';

interface Props {
  /** `null` renders the card back. */
  code: CardCode | null;
  look?: CardLook;
  /** Delay (s) before the turn from the back onto the face starts. */
  flipDelay?: number;
  /** Length (s) of that turn. */
  flipDuration?: number;
  /** Takes part in the hero hand-readout highlight (hero hole cards and board cards only). */
  handHl?: boolean;
  /** Own hole cards: perspective of a card that is turned over again by a fold. */
  faces3d?: boolean;
  /** Small opponent hole card (22..45px wide): the back gets its own constant compositor layer (no flicker). */
  mini?: boolean;
  /**
   * The card was already dealt / turned earlier on this page (layout change, remount), or its owner has always
   * seen the face: place it as it lies, without a turn.
   */
  instant?: boolean;
}

/**
 * Static face-down opponent card. Memoised without props, so a table state tick never re-renders it; the image
 * decodes synchronously once and keeps one constant compositor layer (see .kyoto-card-back-mini in cards.css).
 */
export const MiniBack = memo(function MiniBack() {
  const src = useCardBack();
  return (
    <img
      className="kyoto-card kyoto-card-back kyoto-card-back-mini"
      src={src}
      alt=""
      draggable={false}
      decoding="sync"
      loading="eager"
    />
  );
});

/** Card back of a hero / board card: the same vector back as the opponents (CARD_BACK_SRC), decoded eagerly. */
export function CardBack() {
  const src = useCardBack();
  return <img className="kyoto-card kyoto-card-back" src={src} alt="" draggable={false} decoding="sync" loading="eager" />;
}
/**
 * One physical card. Face down it is the back alone; with a face it is a real double-faced 3D card that turns from
 * its back (rotateY 180 -> 0), whether it was just dealt or has been lying there face down. Showdown lift / dim are
 * CSS classes.
 */
export default function PtCard({ code, look = 'normal', flipDelay = 0, flipDuration = REVEAL_TURN_S, handHl = false, faces3d = false, mini = false, instant = false }: Props) {
  const reduce = useReducedMotion();
  const hl = useHandHighlightMark(handHl ? code : null);
  const winning = look === 'lit' || look === 'sd-opp' || look === 'sd-both';
  // It rises once, when the hand is decided. A card that comes to the table as a winner (turned phone) lies there raised.
  const [wonBefore] = useState(winning);
  const order = use(WinOrder)?.get(code as CardCode);
  return (
    <div
      style={winning && !wonBefore && order ? ({ '--rise-at': `${(order * WIN_STEP_S).toFixed(3)}s` } as CSSProperties) : undefined}
      className={`kyoto-pcard is-${look}${winning ? ` is-winning-card${wonBefore ? '' : ' is-rising'}` : look === 'dim' ? ' is-dimmed-by-showdown' : ''}${faces3d ? ' is-faces-3d' : ''}`}
      data-winning={winning ? 'true' : undefined}
      data-hand-hl={handHl && code ? hl : undefined}
    >
      {code ? (
        <motion.div
          key={code}
          className="kyoto-pcard-flip is-3d"
          initial={instant || reduce ? false : { transform: 'rotateY(180deg)' }}
          animate={{ transform: 'rotateY(0deg)' }}
          transition={reduce ? { duration: 0 } : { duration: flipDuration, delay: flipDelay, ease: CARD_TURN_EASE }}
        >
          <div className="kyoto-pcard-face">
            <CardFace code={code} className="kyoto-card" alt={germanCardName(code)} />
          </div>
          <div className="kyoto-pcard-face is-back" aria-hidden>
            {mini ? <MiniBack /> : <CardBack />}
          </div>
        </motion.div>
      ) : (
        <div key="back" className="kyoto-pcard-flip">{mini ? <MiniBack /> : <CardBack />}</div>
      )}
    </div>
  );
}
