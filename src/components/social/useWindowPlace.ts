import { useEffect, useEffectEvent, useLayoutEffect, useState, type RefObject } from 'react';
import { placeWindow, type Box, type Zone } from '../../social/placeWindow';

/** What a player needs to see while a window is open: selector, how much it hurts to cover it, and the air around it in px. */
export type KeepClear = ReadonlyArray<readonly [selector: string, weight: number, air?: number]>;

/** The second tap of a double tap does not close what the first one opened. */
const SETTLED_MS = 250;
/** The top of the lobby with its rail of views: a window leaves it in sight wherever there is room below. */
const HEAD = '.lc-top-wrap';

/**
 * Stands a small window beside what was tapped and off everything in `keepClear`, whatever size its contents take. A tap
 * beside it closes it and still does what it was meant for; so does a window that changes its size. `opener`: things
 * whose tap opens and closes the window themselves. `open`: false while it is on its way out, then it listens to nothing.
 */
export function useWindowPlace(panel: RefObject<HTMLElement | null>, anchor: Box, keepClear: KeepClear, opener: string, onClose: () => void, open = true): { left: number; top: number } | null {
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const place = useEffectEvent(() => {
    const el = panel.current;
    if (!el) return;
    const zones: Zone[] = keepClear.flatMap(([selector, weight, air = 0]) =>
      [...document.querySelectorAll(selector)].map((z) => {
        const { left, top, width, height } = z.getBoundingClientRect();
        return { left: left - air, top: top - air, width: width + 2 * air, height: height + 2 * air, weight };
      }),
    );
    // On very large screens the controls around the table are enlarged, and lengths inside count in enlarged pixels.
    const style = getComputedStyle(el);
    const zoom = Number(style.zoom) || 1;
    const [top, right, bottom, left] = [style.scrollMarginTop, style.scrollMarginRight, style.scrollMarginBottom, style.scrollMarginLeft].map((px) => parseFloat(px) || 0);
    const head = document.querySelector(HEAD)?.getBoundingClientRect().bottom;
    const spot = placeWindow(anchor, { width: el.offsetWidth * zoom, height: el.offsetHeight * zoom }, { width: window.innerWidth, height: window.innerHeight }, zones, { top, right, bottom, left }, head);
    setAt({ left: spot.left / zoom, top: spot.top / zoom });
  });
  useLayoutEffect(() => {
    if (!open) return;
    place();
    const watch = new ResizeObserver(() => place());
    if (panel.current) watch.observe(panel.current);
    window.addEventListener('resize', onClose);
    return () => {
      watch.disconnect();
      window.removeEventListener('resize', onClose);
    };
  }, [panel, onClose, open]);

  useEffect(() => {
    if (!open) return;
    const since = performance.now();
    const onDown = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || panel.current?.contains(e.target) || e.target.closest(opener)) return;
      if (performance.now() - since > SETTLED_MS) onClose();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [panel, opener, onClose, open]);
  return at;
}
