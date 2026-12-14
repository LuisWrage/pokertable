import { useMemo } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { CardCode } from '../../types/protocol';
import { describeHand } from './handStrength';

interface Props {
  hole: CardCode[] | null;
  board: CardCode[];
  folded: boolean;
}

/** Quiet italic hero hand-strength line; rendered through TableStage's `heroCaption` slot. */
export default function HandStrengthCaption({ hole, board, folded }: Props) {
  const text = useMemo(() => (folded ? null : describeHand(hole, board)), [folded, hole, board]);
  return (
    <AnimatePresence mode="wait">
      {text && (
        <motion.div
          key={text}
          className="hud-hand-caption"
          initial={{ opacity: 0, y: 3 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
        >
          {text}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
