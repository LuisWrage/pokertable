import type { BrowserStorage } from '../../src/utils/browserStorage';

/** localStorage for a test; `data` shows what was written. */
export function memoryStorage(seed: Record<string, string> = {}): BrowserStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(seed));
  return { data, getItem: (key) => data.get(key) ?? null, setItem: (key, value) => void data.set(key, value), removeItem: (key) => void data.delete(key) };
}
