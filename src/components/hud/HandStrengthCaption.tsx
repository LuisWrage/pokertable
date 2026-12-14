import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CardCode } from '../../types/protocol';
import { describeHandParts } from './handStrength';

interface Props {
  hole: CardCode[] | null;
  board: CardCode[];
  folded: boolean;
}

/** Calm hero hand-strength readout (`HAND  PAAR KÖNIGE · TOP KICKER`), the centre box of the bottom-left HUD. */
export default function HandStrengthCaption({ hole, board, folded }: Props) {
  const parts = useMemo(() => (folded ? null : describeHandParts(hole, board)), [folded, hole, board]);
  const ref = useRef<HTMLSpanElement>(null);
  const [showDraw, setShowDraw] = useState(true);
  const main = parts?.main ?? '';
  const draw = parts?.draw ?? null;

  // Draw hint is shown only when the whole line fits; otherwise it lives in title=. The fit is decided by
  // measuring the FULL string off-DOM (canvas) against the fixed-width slot (flex 1 1 0 inside a fixed-width
  // box), so toggling the hint never changes what is observed (no feedback loop) and nothing flickers.
  useLayoutEffect(() => {
    const el = ref.current;
    const host = el?.parentElement;
    if (!el || !host || !draw) { setShowDraw(true); return; }
    const ctx = document.createElement('canvas').getContext('2d');
    const check = () => {
      if (!ctx) return;
      const cs = getComputedStyle(el);
      const fullText = cs.textTransform === 'uppercase' ? `${main} · ${draw}`.toUpperCase() : `${main} · ${draw}`;
      ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const ls = parseFloat(cs.letterSpacing) || 0;
      const textW = ctx.measureText(fullText).width + ls * fullText.length;
      setShowDraw(textW + 2 <= host.clientWidth);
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

  if (!parts) return null;
  const full = draw ? `${main} · ${draw}` : main;
  return (
    <div className="hero-hand-strength" title={full} role="status">
      <span className="label">Hand</span>
      <div className="slot">
        <span ref={ref} className="val">
          {main}
          {draw && showDraw ? ` · ${draw}` : ''}
        </span>
      </div>
    </div>
  );
}
