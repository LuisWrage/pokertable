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

  // Draw hint is shown only when the whole line fits; otherwise it lives in title=. The fit is decided by
  // measuring the FULL string off-DOM (canvas) against the fixed-width parent slot, so toggling the hint never
  // changes what is observed (no feedback loop) and no clipped text is ever rendered.
  useLayoutEffect(() => {
    const el = ref.current;
    const host = el?.parentElement;
    if (!el || !host || !draw) { setShowDraw(true); return; }
    const ctx = document.createElement('canvas').getContext('2d');
    const fullText = `${main} · ${draw}`;
    const check = () => {
      if (!ctx) return;
      const cs = getComputedStyle(el);
      ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const ls = parseFloat(cs.letterSpacing) || 0;
      const textW = ctx.measureText(fullText).width + ls * fullText.length;
      const maxW = parseFloat(cs.maxWidth);
      const avail = Math.min(host.clientWidth, Number.isFinite(maxW) ? maxW : Infinity);
      setShowDraw(textW + 2 <= avail);
    };
    check();
    let lastW = host.clientWidth;
    const ro = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => { if (host.clientWidth !== lastW) { lastW = host.clientWidth; check(); } })
      : null;
    ro?.observe(host);
    void document.fonts?.ready.then(check);
    return () => ro?.disconnect();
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
