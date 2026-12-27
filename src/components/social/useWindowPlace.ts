import { useEffect, useEffectEvent, useLayoutEffect, useState, type RefObject } from 'react';
import { placeWindow, type Box, type Zone } from '../../social/placeWindow';

/** What a player needs to see while a window is open: selector and how much it hurts to cover it. */
export type KeepClear = ReadonlyArray<readonly [selector: string, weight: number]>;

/** The line on top of every screen: a window begins below it wherever there is room for that. */
const TOP_LINE = '.kyoto-turn-text, .m-hud, .lc-top-wrap';
const TOP_LINE_WEIGHT = 4;

/** The second tap of a double tap does not close what the first one opened. */
const SETTLED_MS = 250;

/**
 * Stands a small window beside what was tapped and off everything in `keepClear`, whatever size its contents take. A tap
 * beside it closes it and still does what it was meant for; so does a window that changes its size. `opener`: things
 * whose tap opens and closes the window themselves.
 */
export function useWindowPlace(panel: RefObject<HTMLElement | null>, anchor: Box, keepClear: KeepClear, opener: string, onClose: () => void): { left: number; top: number } | null {
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const place = useEffectEvent(() => {
    const el = panel.current;
    if (!el) return;
    const zones: Zone[] = keepClear.flatMap(([selector, weight]) =>
      [...document.querySelectorAll(selector)].map((z) => {
        const { left, top, width, height } = z.getBoundingClientRect();
        return { left, top, width, height, weight };
      }),
    );
    const lineEnd = Math.max(0, ...[...document.querySelectorAll(TOP_LINE)].map((line) => line.getBoundingClientRect().bottom));
    if (lineEnd) zones.push({ left: 0, top: 0, width: window.innerWidth, height: lineEnd, weight: TOP_LINE_WEIGHT });
    // On very large screens the controls around the table are enlarged, and lengths inside count in enlarged pixels.
    const zoom = Number(getComputedStyle(el).zoom) || 1;
    const spot = placeWindow(anchor, { width: el.offsetWidth * zoom, height: el.offsetHeight * zoom }, { width: window.innerWidth, height: window.innerHeight }, zones);
    setAt({ left: spot.left / zoom, top: spot.top / zoom });
  });
  useLayoutEffect(() => {
    place();
    const watch = new ResizeObserver(() => place());
    if (panel.current) watch.observe(panel.current);
    window.addEventListener('resize', onClose);
    return () => {
      watch.disconnect();
      window.removeEventListener('resize', onClose);
    };
  }, [panel, onClose]);

  useEffect(() => {
    const since = performance.now();
    const onDown = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || panel.current?.contains(e.target) || e.target.closest(opener)) return;
      if (performance.now() - since > SETTLED_MS) onClose();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [panel, opener, onClose]);
  return at;
}
