import { beforeEach, expect, it, vi } from 'vitest';

const felt: string[] = [];
const stored = new Map<string, string>();
vi.mock('#platform/phone', () => ({ canVibrate: true, touch: (strength: string) => felt.push(strength) }));
vi.mock('../src/utils/browserStorage', () => ({
  deviceStore: { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) },
}));
const { feel, setFeelsOn } = await import('../src/utils/feel');

// One clock for all of them: how long ago the last touch was counts.
vi.useFakeTimers();
beforeEach(() => {
  vi.stubGlobal('window', globalThis);
  stored.clear();
  vi.advanceTimersByTime(1000);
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

it('leaves room between two steps, so a finger that slides fast does not rattle', () => {
  for (let ms = 0; ms < 200; ms += 10) {
    feel('step');
    vi.advanceTimersByTime(10);
  }
  expect(felt).toEqual(['tick', 'tick', 'tick', 'tick', 'tick']);
});

it('drops a step right behind another feel, but never the end of the slider behind a step', () => {
  feel('step');
  feel('place');
  feel('place');
  feel('step');
  expect(felt).toEqual(['tick', 'light']);
});

it('says nothing new when a quick swipe folds right after the cards were armed', () => {
  feel('armed');
  vi.advanceTimersByTime(100);
  feel('fold');
  expect(felt).toEqual(['firm']);
  feel('allin');
  expect(felt).toEqual(['firm', 'strong']);
  vi.advanceTimersByTime(500);
  felt.length = 0;
  feel('armed');
  vi.advanceTimersByTime(300);
  feel('fold');
  expect(felt).toEqual(['firm', 'light']);
});

it('has one touch for what lands or worked, two for what did not work or was earned', () => {
  const touches = { place: ['light'], done: ['firm'], no: ['light', 'firm'], note: ['light', 'light'] } as const;
  for (const [name, want] of Object.entries(touches)) {
    vi.advanceTimersByTime(500);
    felt.length = 0;
    feel(name as keyof typeof touches);
    vi.advanceTimersByTime(500);
    expect(felt, name).toEqual(want);
  }
});
