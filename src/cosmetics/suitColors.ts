import { useSyncExternalStore } from 'react';
import { deviceStore } from '../utils/browserStorage';

/**
 * The colours of the card faces on this device: 'classic' is red and black, 'four' gives every suit its own colour.
 * Only this player sees it. Null until somebody has chosen (localStorage `pokerclub:suit-colors`); the cards are
 * classic then, and Floppy asks once (croupier/lessons.ts).
 */
export type SuitColors = 'classic' | 'four';
export const SUIT_COLORS_KEY = 'pokerclub:suit-colors';

const listeners = new Set<() => void>();
let current = read();

function read(): SuitColors | null {
  const stored = deviceStore.getItem(SUIT_COLORS_KEY);
  return stored === 'classic' || stored === 'four' ? stored : null;
}

export const chosenSuitColors = (): SuitColors | null => current;

export function chooseSuitColors(next: SuitColors): void {
  if (next === current) return;
  current = next;
  deviceStore.setItem(SUIT_COLORS_KEY, next);
  listeners.forEach((l) => l());
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== SUIT_COLORS_KEY) return;
    current = read();
    fn();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(fn);
    window.removeEventListener('storage', onStorage);
  };
}

export const useChosenSuitColors = (): SuitColors | null => useSyncExternalStore(subscribe, chosenSuitColors, () => null);
export const useSuitColors = (): SuitColors => useChosenSuitColors() ?? 'classic';
