import { useCallback, useRef } from 'react';
import { useKeptFocus } from '../../hooks/useKeptFocus';

/** Lines come and go in an open drawer: the keyboard stays in it. The ref belongs on any part inside the panel. */
export function usePanelFocus(): (part: HTMLElement | null) => void {
  const panel = useRef<HTMLElement | null>(null);
  useKeptFocus(panel);
  return useCallback((part) => {
    panel.current = part?.closest<HTMLElement>('[role="dialog"]') ?? null;
  }, []);
}
