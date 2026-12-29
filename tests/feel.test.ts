import { beforeEach, expect, it, vi } from 'vitest';

const felt: string[] = [];
const stored = new Map<string, string>();
vi.mock('#platform/phone', () => ({ canVibrate: true, touch: (strength: string) => felt.push(strength) }));
vi.mock('../src/utils/browserStorage', () => ({
  deviceStore: { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) },
}));
const { feel, setFeelsOn } = await import('../src/utils/feel');

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  stored.clear();
  vi.runAllTimers();
  felt.length = 0;
});

it('answers a tap at once, and knocks twice for a check', () => {
  feel('call');
  expect(felt).toEqual(['firm']);
  vi.advanceTimersByTime(500);
  expect(felt).toEqual(['firm']);
  feel('check');
  expect(felt).toEqual(['firm', 'light']);
  vi.advanceTimersByTime(500);
  expect(felt).toEqual(['firm', 'light', 'light']);
});

it('a new feel ends the one before it', () => {
  feel('win');
  feel('fold');
  vi.advanceTimersByTime(500);
  expect(felt).toEqual(['firm', 'light']);
});

it('one switch is for everything that is felt, and answers when it is turned on', () => {
  setFeelsOn(false);
  feel('allin');
  feel('step');
  vi.advanceTimersByTime(500);
  expect(felt).toEqual([]);
  setFeelsOn(true);
  vi.advanceTimersByTime(500);
  expect(felt).toEqual(['firm', 'firm']);
});
