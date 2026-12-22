import { describe, expect, it } from 'vitest';
import { claimReload } from '../src/utils/appParts';

function memory() {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value) };
}

describe('a part of the app is missing after a deploy', () => {
  it('reloads once, not again within a minute, and again for a later deploy', () => {
    const storage = memory();
    expect(claimReload(storage, 1_000_000)).toBe(true);
    expect(claimReload(storage, 1_005_000)).toBe(false);
    expect(claimReload(storage, 1_061_000)).toBe(true);
  });

  it('never reloads when the browser keeps nothing, that would loop', () => {
    expect(claimReload({ getItem: () => null, setItem: () => undefined }, 1_000_000)).toBe(false);
    const blocked = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
    expect(claimReload({ getItem: blocked, setItem: blocked }, 1_000_000)).toBe(false);
  });
});
