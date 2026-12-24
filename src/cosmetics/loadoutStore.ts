import { useMemo, useSyncExternalStore } from 'react';
import { KEEPSAKES } from '../../shared/challenges/keepsakes';
import { deviceStore } from '../utils/browserStorage';
import { emoteBar, sanitizeLoadout, sameLoadout, type CosmeticLoadout, type StickerDef } from '../../shared/cosmetics/loadout';

/**
 * The player's loadout on this device (guest phase, no account yet): localStorage `pokerclub:loadout`.
 * Read through sanitizeLoadout, so an item that became locked simply falls back to the default look.
 */
export const LOADOUT_KEY = 'pokerclub:loadout';

const listeners = new Set<() => void>();
let current: CosmeticLoadout = read();

function read(): CosmeticLoadout {
  try {
    const raw = deviceStore.getItem(LOADOUT_KEY);
    return raw ? sanitizeLoadout(JSON.parse(raw), KEEPSAKES) : {};
  } catch {
    return {};
  }
}

export function getLoadout(): CosmeticLoadout {
  return current;
}

export function setLoadout(next: CosmeticLoadout): void {
  const clean = sanitizeLoadout(next, KEEPSAKES);
  if (sameLoadout(clean, current)) return;
  current = clean;
  deviceStore.setItem(LOADOUT_KEY, JSON.stringify(clean));
  listeners.forEach((l) => l());
}

/** Another tab changed the look. */
function onStorage(e: StorageEvent): void {
  if (e.key !== LOADOUT_KEY) return;
  const next = read();
  if (sameLoadout(next, current)) return;
  current = next;
  listeners.forEach((l) => l());
}

export function subscribeLoadout(fn: () => void): () => void {
  if (listeners.size === 0) window.addEventListener('storage', onStorage);
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
    if (listeners.size === 0) window.removeEventListener('storage', onStorage);
  };
}

export function useLoadout(): CosmeticLoadout {
  return useSyncExternalStore(subscribeLoadout, getLoadout, getLoadout);
}

/** The own sticker tray: eight stickers with their shortcut keys 1-8 (chosen ones first, see emoteBar). */
export function useEmoteBar(): Array<StickerDef & { shortcut: string }> {
  const chosen = useLoadout().emotes;
  return useMemo(() => emoteBar(chosen).map((s, i) => ({ ...s, shortcut: String(i + 1) })), [chosen]);
}
