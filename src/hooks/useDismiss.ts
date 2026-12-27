import { useEffect, useEffectEvent } from 'react';

/**
 * While `open`, a press anywhere but on what belongs to it (`inside`) closes it, and so does Escape. The press is only
 * seen, never swallowed: it still does what it was meant for.
 */
export function useDismiss(open: boolean, inside: (target: Element) => boolean, onClose: () => void, { escape = true } = {}): void {
  const press = useEffectEvent((e: PointerEvent) => {
    if (e.target instanceof Element && !inside(e.target)) onClose();
  });
  const key = useEffectEvent((e: KeyboardEvent) => {
    if (escape && e.key === 'Escape') onClose();
  });
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => press(e);
    const onKey = (e: KeyboardEvent) => key(e);
    document.addEventListener('pointerdown', onDown, { capture: true, passive: true });
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown, { capture: true });
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);
}
