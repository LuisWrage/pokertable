import { AnimatePresence, motion } from 'framer-motion';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { DUR, EASE } from '../ui/motion';
import { AmountText } from './BetTag';

interface Props {
  /** What was won, without the plus; null while there is nothing to show. */
  text: string | null;
  own?: boolean;
}

/**
 * What a hand has brought ("+340", "+24 BB"), beside the stool of whoever won it. It springs up once with the landing pot
 * and stays until the next hand begins.
 */
export default function WinPlus({ text, own = false }: Props) {
  const reduce = useReducedMotion();
  return (
    <AnimatePresence>
      {text !== null && (
        <motion.div
          className={`kyoto-win-plus tabular-nums${own ? ' is-own' : ''}`}
          data-qa={own ? 'hero-win-plus' : 'win-amount'}
          role={own ? 'status' : undefined}
          initial={reduce ? { opacity: 0 } : { opacity: 0, transform: 'scale(0.7)' }}
          animate={reduce ? { opacity: 1 } : { opacity: 1, transform: 'scale(1)' }}
          exit={{ opacity: 0, transition: { duration: DUR.leave, ease: EASE.in } }}
          transition={{ duration: reduce ? DUR.calm : DUR.move, ease: EASE.spring, opacity: { duration: DUR.calm } }}
        >
          +<AmountText text={text} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
