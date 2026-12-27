import { useCallback, useEffect, useRef } from 'react';

/**
 * A press that brings another view takes the keyboard, and whoever hears the page, to its heading. `view` names what
 * stands there now; the function that comes back is called with the press. While something loads the way goes on to what
 * follows.
 */
export function useLanding(view: string): () => void {
  const pressed = useRef(false);
  useEffect(() => {
    if (!pressed.current) return;
    pressed.current = view === 'loading';
    const heading = document.querySelector<HTMLElement>('main h1');
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }, [view]);
  return useCallback(() => {
    pressed.current = true;
  }, []);
}
