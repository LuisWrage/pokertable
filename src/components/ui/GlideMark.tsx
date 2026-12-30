import { useLayoutEffect, useRef } from 'react';
import { DUR, EASE_GLIDE } from '../../config/motion';
import { prefersReducedMotion } from '../../hooks/useReducedMotion';

const CHOSEN = ':scope > [aria-checked="true"], :scope > [aria-pressed="true"], :scope > [aria-current="page"]';

interface Props {
  /** What is chosen in the rail around it: the mark moves whenever this changes. */
  at: string | number | boolean | null;
}

/**
 * The solid mark of a rail (`.rail`): one plate that glides to the chosen cell. It stands first in the rail and reads
 * from the cells themselves which one is chosen, so nothing is said twice. Without a chosen cell it fades. A tap in the
 * middle of a glide turns it around where it is.
 */
export default function GlideMark({ at }: Props) {
  const ref = useRef<HTMLSpanElement>(null);
  const run = useRef<Animation | null>(null);

  useLayoutEffect(() => {
    const mark = ref.current;
    const rail = mark?.parentElement;
    if (!mark || !rail) return;
    const place = (glide: boolean) => {
      const cell = rail.querySelector<HTMLElement>(CHOSEN);
      const width = cell?.offsetWidth ?? 0;
      if (!cell || !width) {
        mark.style.opacity = '0';
        return;
      }
      const x = cell.offsetLeft;
      // Already there or on its way there.
      if (!glide && mark.style.opacity === '1' && mark.style.width === `${width}px` && mark.style.transform === `translateX(${x}px)`) return;
      const now = new DOMMatrix(getComputedStyle(mark).transform);
      const from = { x: now.m41, width: mark.offsetWidth * now.a };
      const wasShown = mark.style.opacity === '1' && from.width > 0;
      run.current?.cancel();
      mark.style.opacity = '1';
      mark.style.width = `${width}px`;
      mark.style.transform = `translateX(${x}px)`;
      if (!glide || !wasShown || prefersReducedMotion() || (from.x === x && from.width === width)) return;
      run.current = mark.animate(
        [{ transform: `translateX(${from.x}px) scaleX(${from.width / width})` }, { transform: `translateX(${x}px) scaleX(1)` }],
        { duration: DUR.slow * 1000, easing: `cubic-bezier(${EASE_GLIDE.join(', ')})` },
      );
    };
    place(true);
    // Fonts, turning the phone, a rail that was folded away: the mark follows without a movement.
    const ro = new ResizeObserver(() => place(false));
    for (const el of [rail, ...rail.children]) if (el !== mark) ro.observe(el);
    return () => ro.disconnect();
  }, [at]);

  return <span className="rail-mark" ref={ref} aria-hidden="true" />;
}
