import { motion, useReducedMotion } from 'framer-motion';
import type { CardCode } from '../../types/protocol';
import { useRasterAsset } from '../../hooks/useRasterAsset';
import { cardSrc } from '../common/game';
import { useHandHighlightMark } from './handHighlightContext';

export type CardLook = 'normal' | 'lit' | 'dim';

interface Props {
  /** `null` renders the card back. */
  code: CardCode | null;
  look?: CardLook;
  /** Delay (s) before the flip starts. */
  flipDelay?: number;
  /** Takes part in the hero hand-readout highlight (hero hole cards and board cards only). */
  handHl?: boolean;
}

/** One physical card: face or back, flip on reveal, showdown lift/dim via CSS classes. */
export default function PtCard({ code, look = 'normal', flipDelay = 0, handHl = false }: Props) {
  const back = useRasterAsset('cardBack');
  const reduce = useReducedMotion();
  const hl = useHandHighlightMark(handHl ? code : null);
  return (
    <div
      className={`kyoto-pcard is-${look}${look === 'lit' ? ' is-winning-card' : look === 'dim' ? ' is-dimmed-by-showdown' : ''}`}
      data-winning={look === 'lit' ? 'true' : undefined}
      data-hand-hl={handHl && code ? hl : undefined}
    >
      <motion.div
        key={code ?? 'back'}
        className="kyoto-pcard-flip"
        initial={{ rotateY: code ? 90 : 0 }}
        animate={{ rotateY: 0 }}
        transition={{ duration: reduce ? 0.12 : 0.3, delay: reduce ? 0 : flipDelay, ease: 'easeOut' }}
      >
        {code ? (
          <img className="kyoto-card" src={cardSrc(code)} alt={code} draggable={false} />
        ) : back ? (
          <img className="kyoto-card kyoto-card-back" src={back} alt="" draggable={false} />
        ) : (
          <div className="kyoto-card kyoto-card-back-css" aria-hidden />
        )}
      </motion.div>
    </div>
  );
}
