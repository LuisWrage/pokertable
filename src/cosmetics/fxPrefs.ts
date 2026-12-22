import { useSyncExternalStore } from 'react';
import { deviceStore } from '../utils/browserStorage';

/**
 * How the win moments of OTHER players play on this device: 'full' or 'subtle' (fewer, fainter, no travel). The own
 * win moment always plays in full. localStorage `pokerclub:fx-others`.
 */
export type OthersFx = 'full' | 'subtle';
export const FX_OTHERS_KEY = 'pokerclub:fx-others';

const listeners = new Set<() => void>();
let current: OthersFx = read();

function read(): OthersFx {
  return deviceStore.getItem(FX_OTHERS_KEY) === 'subtle' ? 'subtle' : 'full';
}

export function getOthersFx(): OthersFx {
  return current;
}

export function setOthersFx(next: OthersFx): void {
  if (next === current) return;
  current = next;
  deviceStore.setItem(FX_OTHERS_KEY, next);
  listeners.forEach((l) => l());
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== FX_OTHERS_KEY) return;
    current = read();
    fn();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(fn);
    window.removeEventListener('storage', onStorage);
  };
}

export function useOthersFx(): OthersFx {
  return useSyncExternalStore(subscribe, getOthersFx, getOthersFx);
}
