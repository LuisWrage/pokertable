import { afterEach, describe, expect, it, vi } from 'vitest';
import { readRecentRooms, recordRecentRoom } from '../src/utils/recentRooms';

afterEach(() => { vi.unstubAllGlobals(); });

describe('tables played last', () => {
  it('lists only tables players made', () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } });
    recordRecentRoom('COMP-BASALT-MP5NUU9E', '5 / 10 · 6 Plätze');
    recordRecentRoom('CASUAL-4F2EEE2A', '5 / 10 · 6 Plätze');
    recordRecentRoom('CLUB-AAAAA');
    expect(readRecentRooms(6).map((r) => [r.code, r.label])).toEqual([['CLUB-AAAAA', 'Tisch']]);
  });
});
