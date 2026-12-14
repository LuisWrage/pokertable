import { motion } from 'framer-motion';
import { chipBreakdown } from './game';

interface Props {
  amount: number;
  label: string;
  /** Direction chips slide in from, in px offset (towards the seat). */
  fromX?: number;
  fromY?: number;
}

export default function ChipStack({ amount, label, fromX = 0, fromY = 30 }: Props) {
  const chips = chipBreakdown(amount);
  return (
    <motion.div
      className="chip-stack"
      initial={{ opacity: 0, x: fromX, y: fromY, scale: 0.7 }}
      animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.6, y: -18, transition: { duration: 0.28 } }}
      transition={{ type: 'spring', stiffness: 240, damping: 22 }}
    >
      <div className="chip-pile" aria-hidden>
        {chips.map((d, i) => (
          <img
            key={`${d}-${i}`}
            src={`/assets/chips/chip-${d}.svg`}
            alt=""
            draggable={false}
            style={{ transform: `translate(${(i % 3) * 5 - 5}px, ${-i * 3}px)` }}
          />
        ))}
      </div>
      <span className="chip-label tabular-nums">{label}</span>
    </motion.div>
  );
}
