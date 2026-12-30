import { useSyncExternalStore } from 'react';

/** A phone held upright, the same words as in the stylesheets of the lobby. */
const query = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 767px) and (orientation: portrait)') : null;

function watch(change: () => void): () => void {
  query?.addEventListener('change', change);
  return () => query?.removeEventListener('change', change);
}

/** Whether the lobby stands on a phone held upright: there its destinations lie at the foot. */
export function useUprightPhone(): boolean {
  return useSyncExternalStore(watch, () => query?.matches ?? false, () => false);
}
