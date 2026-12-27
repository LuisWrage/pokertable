import type { CSSProperties } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { numberEm } from '../../utils/potLine';
import { DUR, EASE } from '../ui/motion';
import { AmountText } from './BetTag';
import type { WinLook } from './winLook';

interface Props {
  /** What was won, without the plus; null while there is nothing to show. */
  text: string | null;
  look?: WinLook;
}

/**
 * What a hand has brought ("+340", "+24 BB"), beside the stool of whoever won it. It springs out of the seat once with the
 * landing pot (seats.css) and stays until the next hand begins. The own one is the largest number on the screen.
 */
export default function WinPlus({ text, look = 'other' }: Props) {
  const own = look !== 'other';
  return (
    <AnimatePresence>
      {text !== null && (
        <motion.div
          className={`kyoto-win-plus tabular-nums is-${look}`}
          style={{ '--digits': numberEm(text) + 0.62 } as CSSProperties}
          data-qa={own ? 'hero-win-plus' : 'win-amount'}
          role={own ? 'status' : undefined}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: DUR.leave, ease: EASE.in } }}
          transition={{ duration: DUR.calm }}
        >
          <span className="kyoto-win-number">+<AmountText text={text} /></span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
