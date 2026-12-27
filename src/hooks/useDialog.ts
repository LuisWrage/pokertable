import { useEffect, useEffectEvent, type RefObject } from 'react';
import { keepTabInside } from '../utils/modalOpen';

/**
 * What every dialog of this page does: the focus goes into the panel and stays there, Escape closes, and afterwards
 * the focus is back on the control that opened it. A field with `autoFocus` keeps the focus it took; else it starts on
 * the control `start` names (a selector), or on the panel itself.
 */
export function useDialog(panel: RefObject<HTMLElement | null>, open: boolean, onClose: () => void, start?: string): void {
  const close = useEffectEvent(onClose);
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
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
      if (opener && opener.isConnected && opener !== document.body) opener.focus({ preventScroll: true });
    };
  }, [open, panel, start]);
}
