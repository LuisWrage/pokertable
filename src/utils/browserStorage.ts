/**
 * localStorage and sessionStorage that never throw. A browser may block them (private window, strict settings) or
 * refuse to write (full); then a value lives as long as the page does, which is enough to finish a hand.
 */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface BrowserStorage extends KeyValueStorage {
  removeItem(key: string): void;
}

function safeStorage(kind: 'localStorage' | 'sessionStorage'): BrowserStorage {
  const memory = new Map<string, string>();
  const attempt = <T>(action: (storage: Storage) => T): { value: T } | null => {
    try {
      return { value: action(window[kind]) };
    } catch {
      return null;
    }
  };
  return {
    getItem: (key) => memory.get(key) ?? attempt((s) => s.getItem(key))?.value ?? null,
    setItem(key, value) {
      if (attempt((s) => s.setItem(key, value))) memory.delete(key);
      else memory.set(key, value);
    },
    removeItem(key) {
      memory.delete(key);
      attempt((s) => s.removeItem(key));
    },
  };
}

export const deviceStore = safeStorage('localStorage');
export const tabStore = safeStorage('sessionStorage');

/** A stored JSON object, or null when it is missing, broken or not what `isValid` expects. */
export function readObject<T extends object>(storage: KeyValueStorage, key: string, isValid: (v: Partial<T>) => boolean): T | null {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(key) ?? 'null');
    return parsed && typeof parsed === 'object' && isValid(parsed) ? (parsed as T) : null;
  } catch {
    return null;
  }
}
