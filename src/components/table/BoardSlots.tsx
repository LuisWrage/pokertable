import { motion, useReducedMotion } from 'framer-motion';
import type { CardCode } from '../../types/protocol';
import PtCard, { type CardLook } from './PtCard';
import { COMMUNITY } from './layout';

interface Props {
  board: CardCode[];
  handId: string;
  lookOf: (code: CardCode) => CardLook;
}

/** Five hairline slots (always visible) holding the dealt Washi community cards. */
export default function BoardSlots({ board, handId, lookOf }: Props) {
  const reduce = useReducedMotion();
  return (
    <div
      className="kyoto-board"
      style={{ left: `${COMMUNITY.centerX}%`, top: `${COMMUNITY.centerY}%`, gap: `${COMMUNITY.gapPct}cqw`, ['--card-w' as string]: `${COMMUNITY.cardWidthPct}cqw` }}
    >
      {Array.from({ length: 5 }, (_, i) => {
        const code = board[i];
        const delay = i < 3 ? i * 0.13 : 0;
        return (
          <div className="kyoto-card-slot" key={i}>
            {code && (
              <motion.div
                key={`${handId}-${code}`}
                className="kyoto-slot-card"
                data-qa="board-card"
                initial={{ opacity: 0, y: '-1.6cqw', scale: 0.9 }}
                animate={{ opacity: 1, y: '0cqw', scale: 1 }}
                transition={reduce ? { duration: 0.12 } : { type: 'spring', stiffness: 300, damping: 28, delay }}
              >
                <PtCard code={code} look={lookOf(code)} flipDelay={delay + 0.04} handHl />
              </motion.div>
            )}
          </div>
        );
      })}
    </div>
  );
}
