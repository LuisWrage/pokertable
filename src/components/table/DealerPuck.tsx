import { motion } from 'framer-motion';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { DUR, EASE } from '../ui/motion';

interface Props {
  /** Centre of the puck, in cqw from the top left corner of the stage. */
  x: number;
  y: number;
}

/** The dealer puck: it slides to the next dealer; with reduced motion it fades in at its new place. */
export default function DealerPuck({ x, y }: Props) {
  const reduce = useReducedMotion();
  const place = `translate(${x}cqw, ${y}cqw)`;
  return (
    <motion.img
      key={reduce ? place : 'puck'}
      className="kyoto-dealer-puck kyoto-z-puck"
      data-qa="dealer-puck"
      src="/assets/chips/dealer-puck.webp"
      alt="Dealer"
      draggable={false}
      initial={reduce ? { opacity: 0, transform: place } : false}
      animate={{ opacity: 1, transform: place }}
      transition={reduce ? { duration: DUR.calm } : { duration: DUR.move, ease: EASE.glide }}
    />
  );
}
