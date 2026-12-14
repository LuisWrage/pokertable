import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { CardCode } from '../../types/protocol';
import { describeHandParts } from './handStrength';

interface Props {
  hole: CardCode[] | null;
  board: CardCode[];
  folded: boolean;
}

/** Quiet italic hero hand-strength line; rendered through TableStage's `heroCaption` slot. */
export default function HandStrengthCaption({ hole, board, folded }: Props) {
  const parts = useMemo(() => (folded ? null : describeHandParts(hole, board)), [folded, hole, board]);
  const ref = useRef<HTMLDivElement>(null);
  const [showDraw, setShowDraw] = useState(true);
  const main = parts?.main ?? '';
  const draw = parts?.draw ?? null;

  // Draw hint is shown only when the whole line fits; otherwise it lives in title=.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !draw) return;
    setShowDraw(true);
    const id = requestAnimationFrame(() => {
      if (el.scrollWidth > el.clientWidth) setShowDraw(false);
    });
    return () => cancelAnimationFrame(id);
  }, [main, draw]);

  const full = parts ? (draw ? `${main} · ${draw}` : main) : '';
  return (
    <AnimatePresence mode="wait">
      {parts && (
        <motion.div
          key={main}
          ref={ref}
          className="hud-hand-caption"
          title={full}
          initial={{ opacity: 0, y: 3 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
        >
          {main}
          {draw && showDraw ? ` · ${draw}` : ''}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
