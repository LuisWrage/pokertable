import { useEffect, useEffectEvent, useState, type RefObject } from 'react';
import { keepTabInside } from '../utils/modalOpen';

/** For each open panel the controls to give the focus back to: the one that opened it, then what `waysBack` adds. */
const openedBy = new WeakMap<Element, HTMLElement[]>();

/**
 * The control that has the focus now, and behind it whatever opened the window this control lies in: a drawer may close
 * for the window that is opened from it, and then its button is gone. Pages are also drawn without a browser (tests).
 */
function waysBack(): HTMLElement[] {
  if (typeof document === 'undefined') return [];
  const now = document.activeElement;
  if (!(now instanceof HTMLElement) || now === document.body) return [];
  const around = now.closest('[role="dialog"]');
  return [now, ...((around && openedBy.get(around)) ?? [])];
}

/**
 * What every dialog of this page does: the focus goes into the panel and stays there, Escape closes, and afterwards
 * the focus is back on the control that opened it. A field with `autoFocus` keeps the focus it took; else it starts on
 * the control `start` names (a selector), or on the panel itself.
 */
export function useDialog(panel: RefObject<HTMLElement | null>, open: boolean, onClose: () => void, start?: string): void {
  const close = useEffectEvent(onClose);
  // Read while the dialog is drawn: a field with `autoFocus` takes the focus before the first effect runs.
  const [was, setWas] = useState<{ open: boolean; openers: HTMLElement[] }>({ open: false, openers: [] });
  if (was.open !== open) setWas({ open, openers: open ? waysBack() : [] });
  const { openers } = was;
  useEffect(() => {
    if (!open) return;
    if (panel.current) openedBy.set(panel.current, openers);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      keepTabInside(e, panel.current);
    };
    window.addEventListener('keydown', onKey);
    const raf = requestAnimationFrame(() => {
      if (panel.current?.contains(document.activeElement)) return;
      const first = start ? panel.current?.querySelector<HTMLElement>(start) : null;
      (first ?? panel.current)?.focus({ preventScroll: true });
    });
    return () => {
      window.removeEventListener('keydown', onKey);
      cancelAnimationFrame(raf);
      openers.find((el) => el.isConnected)?.focus({ preventScroll: true });
    };
  }, [open, openers, panel, start]);
}
