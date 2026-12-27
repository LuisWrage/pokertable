import { useEffect, type RefObject } from 'react';

/**
 * A menu takes the focus from the control that opened it to its first entry, and gives it back when it closes. A finger on
 * an iPhone focuses nothing: there the menu leaves everything as it is.
 */
export function useMenuFocus(menu: RefObject<HTMLElement | null>, open: boolean): void {
  useEffect(() => {
    const root = menu.current;
    const from = document.activeElement;
    if (!open || !root || !(from instanceof HTMLElement) || from === document.body) return;
    const focusVisible = from.matches(':focus-visible');
    root.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus({ preventScroll: true, focusVisible });
    return () => {
      if (root.contains(document.activeElement)) from.focus({ preventScroll: true });
    };
  }, [menu, open]);
}
