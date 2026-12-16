import { memo, useRef } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import type { CardCode } from '../../types/protocol';
import { useCardBack } from '../../hooks/useCardBack';
import { cardSrc } from '../common/game';
import { useHandHighlightMark } from './handHighlightContext';

/**
 * - `lit` / `dim`: showdown winners' five vs the rest (dim = filter only, never opacity)
 * - `sd-hero` / `sd-opp` / `sd-both`: an opponent won the showdown: hero's hand (white), the winner's hand (red),
 *   cards in both hands (white + red double frame)
 */
export type CardLook = 'normal' | 'lit' | 'dim' | 'sd-hero' | 'sd-opp' | 'sd-both';

interface Props {
  /** `null` renders the card back. */
  code: CardCode | null;
  look?: CardLook;
  /** Delay (s) before the flip starts. */
  flipDelay?: number;
  /** Takes part in the hero hand-readout highlight (hero hole cards and board cards only). */
  handHl?: boolean;
  /**
   * Thrown onto the felt (table show): always turn from the kumiko back, timed by the throw choreography.
   * `duration` is the length of the turn in seconds.
   */
  thrown?: { duration: number; delay: number } | null;
  /**
   * Always build the face-up card as a real double-faced 3D card (washi face + vector back, backface hidden), so
   * the back is decoded before a fold turns the card over (hero hole cards).
   */
  faces3d?: boolean;
  /** Small opponent hole card (22..45px wide): the back gets its own constant compositor layer (no flicker). */
  mini?: boolean;
  /**
   * The card was already dealt / turned earlier on this page (layout change, remount): place it as it lies,
   * without the deal flip or the reveal turn.
   */
  instant?: boolean;
}

/** Real 3D turn of a card that was lying face down: rotateY 180 -> 0 over 380ms. */
const REVEAL = { duration: 0.38, ease: [0.22, 1, 0.36, 1] } as const;

/**
 * Static face-down opponent card. Memoised without props, so a table state tick never re-renders it; the image
 * decodes synchronously once and keeps one constant compositor layer (see .kyoto-card-back-mini in kyoto-feel.css).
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
const Back = CardBack;

/** One physical card: face or back, flip on reveal, showdown lift/dim via CSS classes. */
export default function PtCard({ code, look = 'normal', flipDelay = 0, handHl = false, thrown = null, faces3d = false, mini = false, instant = false }: Props) {
  const reduce = useReducedMotion();
  const hl = useHandHighlightMark(handHl ? code : null);
  // A card that was on the table face down and turns face up (showdown / Show One / Show Both) gets the
  // double-faced 3D turn; a card dealt face up keeps the short deal flip.
  const wasBack = useRef(code === null);
  const reveal = code !== null && (wasBack.current || thrown !== null);
  if (code === null) wasBack.current = true;

  const winning = look === 'lit' || look === 'sd-hero' || look === 'sd-opp' || look === 'sd-both';
  return (
    <div
      className={`kyoto-pcard is-${look}${winning ? ' is-winning-card' : look === 'dim' ? ' is-dimmed-by-showdown' : ''}${faces3d ? ' is-faces-3d' : ''}`}
      data-winning={winning ? 'true' : undefined}
      data-hand-hl={handHl && code ? hl : undefined}
    >
      {reveal ? (
        <motion.div
          key={`reveal-${code}`}
          className="kyoto-pcard-flip is-3d"
          initial={instant ? false : { rotateY: reduce ? 0 : 180 }}
          animate={{ rotateY: 0 }}
          transition={
            reduce
              ? { duration: 0 }
              : thrown
                ? { duration: thrown.duration, delay: thrown.delay, ease: [0.45, 0, 0.25, 1] }
                : { ...REVEAL, delay: flipDelay }
          }
        >
          <div className="kyoto-pcard-face">
            <img className="kyoto-card" src={cardSrc(code)} alt={code} draggable={false} />
          </div>
          <div className="kyoto-pcard-face is-back" aria-hidden>
            {mini ? <MiniBack /> : <Back />}
          </div>
        </motion.div>
      ) : (
        <motion.div
          key={code ?? 'back'}
          className="kyoto-pcard-flip"
          initial={instant ? false : { rotateY: code ? 90 : 0 }}
          animate={{ rotateY: 0 }}
          transition={{ duration: reduce ? 0.12 : 0.3, delay: reduce ? 0 : flipDelay, ease: 'easeOut' }}
        >
          {code && faces3d ? (
            <>
              <div className="kyoto-pcard-face">
                <img className="kyoto-card" src={cardSrc(code)} alt={code} draggable={false} />
              </div>
              <div className="kyoto-pcard-face is-back" aria-hidden>
                <Back />
              </div>
            </>
          ) : code ? (
            <img className="kyoto-card" src={cardSrc(code)} alt={code} draggable={false} />
          ) : mini ? (
            <MiniBack />
          ) : (
            <Back />
          )}
        </motion.div>
      )}
    </div>
  );
}
