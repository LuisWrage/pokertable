import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { prefersReducedMotion } from '../../hooks/useReducedMotion';
import { cssCurve, DUR, EASE } from '../ui/motion';

/** The table with its seats around it, in widths of the table. */
const ACROSS = 1.17;
const DOWN = 0.68;
const WIDEST = 1060;
/** Below this width (px) nobody could read what lies on the cloth: the table stays away. */
const NARROWEST = 160;

interface Place {
  x: number;
  y: number;
  width: number;
}

function placeIn(room: DOMRect): Place {
  return {
    x: Math.round(room.left + room.width / 2),
    y: Math.round(room.top + room.height / 2),
    width: Math.floor(Math.min(room.width / ACROSS, room.height / DOWN, WIDEST)),
  };
}

/** Where the table is to be seen while it still glides: the next glide sets off from there. The lean towards the pointer
    (.lc-plane) does not count. */
function onItsWay(el: HTMLElement, target: Place): Place {
  if (!el.getAnimations().length) return target;
  const seen = el.getBoundingClientRect();
  const plane = el.offsetParent?.getBoundingClientRect();
  return { x: seen.left + seen.width / 2 - (plane?.left ?? 0), y: seen.top + seen.height / 2 - (plane?.top ?? 0), width: seen.width };
}

/**
 * Puts the table into the middle of the free place the layout leaves for it, as large as it fits, before anything is
 * painted. When that place changes (another view, another step) the table glides over; while the window is resized it
 * simply follows. A place that is not on the page leaves the table where it was.
 * Returns whether there is room for a table at all.
 */
export function useTablePlace(slot: RefObject<HTMLElement | null>, table: RefObject<HTMLElement | null>): boolean {
  const now = useRef<Place | null>(null);
  const screen = useRef('');
  /** Somebody has seen the table: from then on it glides. */
  const seen = useRef(false);
  const [room, setRoom] = useState(true);

  const put = useCallback(() => {
    const el = table.current;
    const free = slot.current?.getBoundingClientRect();
    if (!el || !free || !free.width) return;
    const next = placeIn(free);
    const before = now.current;
    const size = `${window.innerWidth}x${window.innerHeight}`;
    const resized = screen.current !== size;
    screen.current = size;
    setRoom(next.width >= NARROWEST);
    if (next.width < NARROWEST || (before && before.x === next.x && before.y === next.y && before.width === next.width)) return;
    const from = before && onItsWay(el, before);
    now.current = next;
    el.style.left = `${next.x}px`;
    el.style.top = `${next.y}px`;
    el.style.width = `${next.width}px`;
    if (!from || resized || !seen.current || prefersReducedMotion()) return;
    el.animate(
      [{ transform: `translate(${from.x - next.x}px, ${from.y - next.y}px) scale(${from.width / next.width})` }, { transform: 'none' }],
      { duration: DUR.move * 1000, easing: cssCurve(EASE.glide) },
    );
  }, [slot, table]);

  // After every render, because a step or a view changes the layout; the observer sees what changes without one.
  useLayoutEffect(put);
  useEffect(() => {
    const frame = requestAnimationFrame(() => { seen.current = true; });
    return () => cancelAnimationFrame(frame);
  }, []);
  useLayoutEffect(() => {
    if (!slot.current || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(put);
    watch.observe(slot.current);
    window.addEventListener('resize', put);
    return () => {
      watch.disconnect();
      window.removeEventListener('resize', put);
    };
  }, [slot, put]);

  return room;
}
