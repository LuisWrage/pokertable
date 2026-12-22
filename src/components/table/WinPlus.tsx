import { motion } from 'framer-motion';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { AmountText } from './BetTag';

/** Visible time of the hero's big "+N" (rise, rest, soft fade). */
export const WIN_PLUS_MS = 1800;
const EASE_RISE: [number, number, number, number] = [0.16, 1, 0.3, 1];

/**
 * Hero won a pot: large, crisp net "+N" (or "+24 BB") in light jade washi on the table axis. Quick clean rise
 * (scale 0.82 -> 1.04 -> 1, translateY 12px -> -10px), short rest, soft fade. Transform + opacity only.
 */
export default function WinPlus({ text }: { text: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={`kyoto-win-plus tabular-nums ${text.length >= 6 ? 'is-long' : ''}`}
      data-qa="hero-win-plus"
      role="status"
      initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.82, y: 12 }}
      animate={
        reduce
          ? { opacity: [0, 1, 1, 0] }
          : { opacity: [0, 1, 1, 1, 0], scale: [0.82, 1.04, 1, 1, 1], y: [12, -6, -10, -10, -16] }
      }
      transition={
        reduce
          ? { duration: WIN_PLUS_MS / 1000, times: [0, 0.05, 0.85, 1] }
          : { duration: WIN_PLUS_MS / 1000, times: [0, 0.14, 0.26, 0.78, 1], ease: EASE_RISE }
      }
    >
      +<AmountText text={text} />
    </motion.div>
  );
}
