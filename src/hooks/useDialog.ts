import { useEffect, useEffectEvent, useState, type RefObject } from 'react';
import { keepTabInside } from '../utils/modalOpen';

const focused = () => (document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null);

/**
 * What every dialog of this page does: the focus goes into the panel and stays there, Escape closes, and afterwards
 * the focus is back on the control that opened it. A field with `autoFocus` keeps the focus it took; else it starts on
 * the control `start` names (a selector), or on the panel itself.
 */
export function useDialog(panel: RefObject<HTMLElement | null>, open: boolean, onClose: () => void, start?: string): void {
  const close = useEffectEvent(onClose);
  // Read while the dialog is drawn: a field with `autoFocus` takes the focus before the first effect runs.
  const [was, setWas] = useState<{ open: boolean; opener: HTMLElement | null }>({ open: false, opener: null });
  if (was.open !== open) setWas({ open, opener: open ? focused() : null });
  const { opener } = was;
  useEffect(() => {
    if (!open) return;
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
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open, opener, panel, start]);
}
