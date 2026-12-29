import { useEffect, useRef, useState } from 'react';
import { fmtInt } from '../../../shared/utils/format';
import { prefersReducedMotion } from '../../hooks/useReducedMotion';

const COUNT_MS = 600;

/**
 * A number that counts to its new value when it changes. The first showing is the value itself, a new value in the
 * middle of a count goes on from where it is, and with reduced motion it stands at once. While it counts, a screen
 * reader gets the end value only.
 */
export default function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(value);
  const at = useRef(value);

  useEffect(() => {
    const from = at.current;
    const land = () => {
      at.current = value;
      setShown(value);
    };
    if (from === value) return;
    if (prefersReducedMotion()) return land();
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const t = Math.min(1, Math.max(0, (now - start) / COUNT_MS));
      if (t === 1) return land();
      at.current = Math.round(from + (value - from) * (1 - (1 - t) ** 3));
      setShown(at.current);
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);

  if (shown === value) return fmtInt(value);
  return (
    <>
      <span aria-hidden="true">{fmtInt(shown)}</span>
      <span className="lc-visually-hidden">{fmtInt(value)}</span>
    </>
  );
}
