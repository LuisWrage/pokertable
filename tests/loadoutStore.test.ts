import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryStorage } from './support/memoryStorage';

const page = new EventTarget();

/** What the browser tells this tab when another tab of the same site wrote to the storage. */
function otherTabWrites(store: ReturnType<typeof memoryStorage>, key: string, value: string) {
  store.setItem(key, value);
  page.dispatchEvent(Object.assign(new Event('storage'), { key }));
}

describe('the look of this device', () => {
  const store = memoryStorage();

  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('window', Object.assign(page, { localStorage: store }));
  });

  it('tells every listener about a change in another tab, and nobody who left', async () => {
    const { LOADOUT_KEY, getLoadout, subscribeLoadout } = await import('../src/cosmetics/loadoutStore');
    const first = vi.fn();
    const second = vi.fn();
    const leaveFirst = subscribeLoadout(first);
    subscribeLoadout(second);

    otherTabWrites(store, LOADOUT_KEY, JSON.stringify({ background: 'bg_kyoto_night' }));
    expect(getLoadout().background).toBe('bg_kyoto_night');
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);

    leaveFirst();
    otherTabWrites(store, LOADOUT_KEY, '{}');
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
  });
});
