import { motion } from 'framer-motion';
import type { CardCode } from '../../types/protocol';
import { useRasterAsset } from '../../hooks/useRasterAsset';
import { cardSrc } from './game';

interface Props {
  /** `null` renders the card back. */
  code: CardCode | null;
  rotate?: number;
  /** Delay (s) for deal / flip choreography. */
  delay?: number;
  /** Animate in from the dealer area. */
  deal?: boolean;
  dim?: boolean;
  highlight?: boolean;
  className?: string;
}

export function CardBack() {
  const back = useRasterAsset('cardBack');
  if (back) return <img className="card-face" src={back} alt="" draggable={false} />;
  return <div className="card-back-css" aria-hidden />;
}

export default function CardView({ code, rotate = 0, delay = 0, deal = true, dim, highlight, className }: Props) {
  return (
    <motion.div
      className={`card ${dim ? 'is-dim' : ''} ${highlight ? 'is-win' : ''} ${className ?? ''}`}
      initial={deal ? { opacity: 0, y: -26, scale: 0.78, rotate: rotate - 14 } : false}
      animate={{ opacity: 1, y: 0, scale: 1, rotate }}
      transition={{ type: 'spring', stiffness: 260, damping: 24, delay }}
    >
      <motion.div
        key={code ?? 'back'}
        className="card-flipper"
        initial={deal ? { rotateY: code ? 90 : 0 } : false}
        animate={{ rotateY: 0 }}
        transition={{ duration: 0.32, delay: delay + 0.04, ease: 'easeOut' }}
      >
        {code ? (
          <img className="card-face" src={cardSrc(code)} alt={code} draggable={false} />
        ) : (
          <CardBack />
        )}
      </motion.div>
    </motion.div>
  );
}
