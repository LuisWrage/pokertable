import { useSyncExternalStore } from 'react';

export const isPageVisible = (): boolean => document.visibilityState === 'visible';

function subscribe(onChange: () => void): () => void {
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
}

/** False while the page is in another tab's shadow or the phone shows something else. */
export const usePageVisible = (): boolean => useSyncExternalStore(subscribe, isPageVisible, () => true);
