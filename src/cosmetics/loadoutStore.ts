import { useSyncExternalStore } from 'react';
import { sanitizeLoadout, sameLoadout, type CosmeticLoadout } from './loadout';

/**
 * The player's loadout on this device (guest phase, no account yet): localStorage `pokerclub:loadout`.
 * Read through sanitizeLoadout, so an item that became locked simply falls back to the default look.
 */
export const LOADOUT_KEY = 'pokerclub:loadout';

const listeners = new Set<() => void>();
let current: CosmeticLoadout = read();

function read(): CosmeticLoadout {
  try {
    const raw = window.localStorage.getItem(LOADOUT_KEY);
    return raw ? sanitizeLoadout(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

export function getLoadout(): CosmeticLoadout {
  return current;
}

export function setLoadout(next: CosmeticLoadout): void {
  const clean = sanitizeLoadout(next);
  if (sameLoadout(clean, current)) return;
  current = clean;
  try {
    window.localStorage.setItem(LOADOUT_KEY, JSON.stringify(clean));
  } catch {
    /* private mode: keep it for this tab */
  }
  listeners.forEach((l) => l());
}

export function subscribeLoadout(fn: () => void): () => void {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== LOADOUT_KEY) return;
    const next = read();
    if (sameLoadout(next, current)) return;
    current = next;
    fn();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(fn);
    window.removeEventListener('storage', onStorage);
  };
}

export function useLoadout(): CosmeticLoadout {
  return useSyncExternalStore(subscribeLoadout, getLoadout, getLoadout);
}
