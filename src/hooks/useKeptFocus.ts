import { useEffect, type RefObject } from 'react';

const CAN_FOCUS = 'button:not(:disabled), a[href], [role="slider"]';
const isThere = (el: Element) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';

/**
 * Whoever uses the keyboard never falls out of the page: when the control that had the focus goes away or is switched
 * off (its line was answered, another view came), the focus moves to the nearest thing that is still there. Where the
 * whole view changed that is its heading, otherwise the first control beside the one that went.
 */
export function useKeptFocus(root: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    /** The control that had the focus last, and everything around it from the inside out. */
    let way: Element[] = [];
    let frame = 0;
    const onFocus = ({ target }: FocusEvent) => {
      way = [];
      if (!(target instanceof Element) || !root.current?.contains(target)) return;
      for (let el: Element | null = target; el && el !== root.current; el = el.parentElement) way.push(el);
      way.push(root.current);
    };
    const look = () => {
      if (!way.length || document.activeElement !== document.body || (isThere(way[0]) && !way[0].matches(':disabled'))) return;
      const heading = [...(root.current?.querySelectorAll<HTMLElement>('h1') ?? [])].find(isThere);
      for (const el of way.slice(1).filter(isThere)) {
        if (heading && el.contains(heading)) {
          heading.tabIndex = -1;
          return heading.focus({ preventScroll: true });
        }
        const next = [...el.querySelectorAll<HTMLElement>(CAN_FOCUS)].find((one) => one.tabIndex >= 0 && isThere(one) && !one.closest('[inert]'));
        if (next) return next.focus({ preventScroll: true });
      }
    };
    // Two frames after the page changed: a step or a window that takes the focus itself has done so by then, and the
    // browser has taken it off a control that was switched off.
    const watch = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { frame = requestAnimationFrame(look); });
    });
    document.addEventListener('focusin', onFocus);
    watch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'disabled', 'inert'] });
    return () => {
      document.removeEventListener('focusin', onFocus);
      watch.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [root]);
}
