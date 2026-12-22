import { afterEach, describe, expect, it, vi } from 'vitest';
import { deviceStore, readObject } from '../src/utils/browserStorage';
import { memoryStorage } from './support/memoryStorage';

afterEach(() => vi.unstubAllGlobals());

describe('browser storage', () => {
  it('keeps values for the page when the browser blocks storage', () => {
    vi.stubGlobal('window', {
      get localStorage() {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
    expect(deviceStore.getItem('seat')).toBeNull();
    deviceStore.setItem('seat', '3');
    expect(deviceStore.getItem('seat')).toBe('3');
    deviceStore.removeItem('seat');
    expect(deviceStore.getItem('seat')).toBeNull();
  });

  it('keeps the newest value when the storage is full, and goes back to it when there is room', () => {
    const data = memoryStorage({ name: 'old' });
    let full = true;
    vi.stubGlobal('window', {
      localStorage: {
        getItem: data.getItem,
        setItem: (k: string, v: string) => {
          if (full) throw new DOMException('full', 'QuotaExceededError');
          data.setItem(k, v);
        },
      },
    });
    deviceStore.setItem('name', 'new');
    expect(deviceStore.getItem('name')).toBe('new');
    full = false;
    deviceStore.setItem('name', 'newer');
    expect(data.getItem('name')).toBe('newer');
    expect(deviceStore.getItem('name')).toBe('newer');
  });

  it('drops broken or foreign objects', () => {
    const isSeat = (v: Partial<{ seat: number }>) => typeof v.seat === 'number';
    expect(readObject<{ seat: number }>(memoryStorage({ a: '{"seat":2}' }), 'a', isSeat)).toEqual({ seat: 2 });
    for (const a of ['{"seat":"2"}', '{oops', 'null', '7']) expect(readObject(memoryStorage({ a }), 'a', isSeat)).toBeNull();
  });
});
