import { motion, useReducedMotion } from 'framer-motion';
import type { CardCode } from '../../types/protocol';
import { useRasterAsset } from '../../hooks/useRasterAsset';
import { cardSrc } from '../common/game';

export type CardLook = 'normal' | 'lit' | 'dim';

interface Props {
  /** `null` renders the card back. */
  code: CardCode | null;
  look?: CardLook;
  /** Delay (s) before the flip starts. */
  flipDelay?: number;
}

/** One physical card: face or back, flip on reveal, showdown lift/dim via CSS classes. */
export default function PtCard({ code, look = 'normal', flipDelay = 0 }: Props) {
  const back = useRasterAsset('cardBack');
  const reduce = useReducedMotion();
  return (
    <div className={`pt-card is-${look}`}>
      <motion.div
        key={code ?? 'back'}
        className="pt-card-flip"
        initial={{ rotateY: code ? 90 : 0 }}
        animate={{ rotateY: 0 }}
        transition={{ duration: reduce ? 0.12 : 0.3, delay: reduce ? 0 : flipDelay, ease: 'easeOut' }}
      >
        {code ? (
          <img className="pt-card-face" src={cardSrc(code)} alt={code} draggable={false} />
        ) : back ? (
          <img className="pt-card-face" src={back} alt="" draggable={false} />
        ) : (
          <div className="pt-card-face pt-card-back-css" aria-hidden />
        )}
      </motion.div>
    </div>
  );
}
