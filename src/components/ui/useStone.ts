import { useLayoutEffect, useRef, type RefObject } from 'react';
import { prefersReducedMotion } from '../../hooks/useReducedMotion';
import { cssCurve, DUR, EASE } from './motion';

/**
 * The stone lies inside the chosen cell, so at rest plain layout holds it in place, whatever the size of the window or
 * of the words. When the choice changes it sets off from the cell it lay in before.
 */
export function useStone(chosen: unknown): RefObject<HTMLDivElement | null> {
  const groove = useRef<HTMLDivElement>(null);
  const last = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const stone = groove.current?.querySelector<HTMLElement>('.ui-stone') ?? null;
    const cell = stone?.parentElement ?? null;
    const from = last.current;
    last.current = cell;
    if (!stone || !cell || !from || from === cell || !from.isConnected) return;
    if (prefersReducedMotion()) {
      stone.animate([{ opacity: 0 }, { opacity: 1 }], { duration: DUR.calm * 1000 });
      return;
    }
    const start = `translateX(${from.offsetLeft - cell.offsetLeft}px) scaleX(${from.offsetWidth / cell.offsetWidth})`;
    stone.animate([{ transform: start }, { transform: 'none' }], { duration: DUR.snap * 1000, easing: cssCurve(EASE.out) });
  }, [chosen]);
  return groove;
}
