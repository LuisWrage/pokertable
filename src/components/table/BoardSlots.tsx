import { motion, useReducedMotion } from 'framer-motion';
import type { CardCode } from '../../types/protocol';
import PtCard, { type CardLook } from './PtCard';
import { STAGE } from './layout';

/** Five subtle brass corner-bracket marks on the felt; always rendered. */
export function BoardSlotMarks() {
  return (
    <>
      {STAGE.board.slots.map((s, i) => (
        <span key={i} className="pt-slot" style={{ left: `${s.x}%`, top: `${s.y}%` }} aria-hidden>
          <i className="pt-slot-c tl" />
          <i className="pt-slot-c tr" />
          <i className="pt-slot-c bl" />
          <i className="pt-slot-c br" />
        </span>
      ))}
    </>
  );
}

interface Props {
  board: CardCode[];
  handId: string;
  lookOf: (code: CardCode) => CardLook;
}

/** Board cards, absolutely placed on the slot centres so they land on their marks. */
export function BoardCards({ board, handId, lookOf }: Props) {
  const reduce = useReducedMotion();
  return (
    <>
      {board.slice(0, 5).map((code, i) => {
        const slot = STAGE.board.slots[i];
        if (!slot) return null;
        const delay = i < 3 ? i * 0.13 : 0;
        return (
          <motion.div
            key={`${handId}-${code}`}
            className="pt-board-card"
            style={{ left: `${slot.x}%`, top: `${slot.y}%` }}
            initial={{ opacity: 0, y: '-1.6cqw', scale: 0.9 }}
            animate={{ opacity: 1, y: '0cqw', scale: 1 }}
            transition={reduce ? { duration: 0.12 } : { type: 'spring', stiffness: 300, damping: 28, delay }}
          >
            <PtCard code={code} look={lookOf(code)} flipDelay={delay + 0.04} />
          </motion.div>
        );
      })}
    </>
  );
}
