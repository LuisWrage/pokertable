import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import type { CardCode } from '../../types/protocol';
import { useRasterAsset } from '../../hooks/useRasterAsset';
import { cardSrc } from '../common/game';
import { heroFoldTotal } from '../../utils/foldThrow';
import { MUCK_PEEK, MUCK_PILE, offsetCqw } from './layout';

interface Props {
  /** Hero's own two folded cards (client-only, never sent anywhere). */
  cards: CardCode[];
}

/** Peek card width at a 1440px stage (78px) and the muck size (34px). */
const PEEK_W_CQW = 5.42;
const MUCK_SCALE = 34 / 78;
/** Horizontal distance between the two peek cards (cqw). */
const PEEK_GAP_CQW = 5.9;
const FLIP = { duration: 0.28, ease: [0.22, 1, 0.36, 1] } as const;

const pct = (n: number) => `${n}%`;

/**
 * Hero's folded hand as a small crossed face-down muck pile in the table centre. Hover (mouse) or a tap
 * turns both cards over and lifts them, enlarged, above the board zone with a tiny "DEIN FOLD" caption.
 * Purely local: other players never receive folded cards from the server, so they can never see this.
 */
export default function MuckPeek({ cards }: Props) {
  const reduce = useReducedMotion();
  const back = useRasterAsset('cardBack');
  const [hover, setHover] = useState(false);
  const [pinned, setPinned] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const peek = hover || pinned;
  const lift = offsetCqw(MUCK_PILE, MUCK_PEEK);

  // A tapped (pinned) peek closes on the next press anywhere else.
  useEffect(() => {
    if (!pinned) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && e.target instanceof Node && !ref.current.contains(e.target)) setPinned(false);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [pinned]);

  const t = reduce ? { duration: 0 } : FLIP;
  return (
    <div className={`pt-at ${peek ? 'kyoto-z-peek' : 'kyoto-z-muck'}`} style={{ left: pct(MUCK_PILE.x), top: pct(MUCK_PILE.y) }}>
      <motion.div
        className="kyoto-muck"
        initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        // Appears once the physical fold throw (FoldThrow) has swept the pair into the muck.
        transition={{ duration: 0.26, delay: heroFoldTotal(!!reduce) - 0.08, ease: [0.22, 1, 0.36, 1] }}
      >
        <button
          ref={ref}
          type="button"
          className="kyoto-muck-hit"
          data-qa="hero-muck"
          aria-label="Deine gefoldeten Karten ansehen"
          aria-pressed={pinned}
          onPointerEnter={(e) => { if (e.pointerType === 'mouse') setHover(true); }}
          onPointerLeave={(e) => { if (e.pointerType === 'mouse') setHover(false); }}
          onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) setHover(true); }}
          onBlur={() => setHover(false)}
          onClick={(e) => { if (e.detail === 0 || (e.nativeEvent as PointerEvent).pointerType !== 'mouse') setPinned((p) => !p); }}
        />
        {cards.slice(0, 2).map((code, i) => {
          const sign = i === 0 ? -1 : 1;
          return (
            <motion.div
              key={code}
              className="kyoto-muck-card"
              style={{ width: `${PEEK_W_CQW}cqw` }}
              initial={false}
              animate={
                peek
                  ? { x: `${lift.x + sign * (PEEK_GAP_CQW / 2)}cqw`, y: `${lift.y}cqw`, scale: 1, rotate: sign * 2, rotateY: 0 }
                  : { x: `${sign * 0.55}cqw`, y: '0cqw', scale: MUCK_SCALE, rotate: sign * 11, rotateY: 180 }
              }
              transition={{ ...t, delay: peek && !reduce ? i * 0.04 : 0 }}
            >
              <div className="kyoto-pcard-face">
                <img className="kyoto-card" src={cardSrc(code)} alt={peek ? code : ''} draggable={false} />
              </div>
              <div className="kyoto-pcard-face is-back" aria-hidden>
                {back ? <img className="kyoto-card kyoto-card-back" src={back} alt="" draggable={false} /> : <div className="kyoto-card kyoto-card-back-css" />}
              </div>
            </motion.div>
          );
        })}
        <motion.span
          className="kyoto-muck-caption"
          style={{ left: `${lift.x}cqw`, top: `${lift.y}cqw` }}
          initial={false}
          animate={{ opacity: peek ? 1 : 0 }}
          transition={{ duration: 0.2, delay: peek && !reduce ? 0.12 : 0 }}
          aria-hidden
        >
          Dein Fold
        </motion.span>
      </motion.div>
    </div>
  );
}
