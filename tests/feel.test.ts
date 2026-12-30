import { beforeEach, expect, it, vi } from 'vitest';
import type { Haptic } from '../src/platform/types';
import type { Feel } from '../src/utils/feel';

const felt: string[] = [];
const stored = new Map<string, string>();
vi.mock('#platform/phone', () => ({ canVibrate: true, touch: (haptic: string) => felt.push(haptic) }));
vi.mock('../src/utils/browserStorage', () => ({
  deviceStore: { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) },
}));
const { feel, setFeelsOn } = await import('../src/utils/feel');

// One clock for all of them: how long ago the last touch was counts.
vi.useFakeTimers();
beforeEach(() => {
  stored.clear();
  vi.advanceTimersByTime(1000);
  felt.length = 0;
});

it('gives every moment one touch of one of the five kinds, and nothing comes after it', () => {
  const kinds = {
    step: 'select',
    place: 'light', note: 'light', deal: 'light', check: 'light', fold: 'light', armed: 'light', no: 'light',
    done: 'medium', call: 'medium', raise: 'medium', allin: 'medium', turn: 'medium', hit: 'medium',
    win: 'success',
    late: 'warning', hurry: 'warning',
  } satisfies Record<Feel, Haptic>;
  for (const [name, kind] of Object.entries(kinds)) {
    vi.advanceTimersByTime(500);
    felt.length = 0;
    feel(name as Feel);
    vi.advanceTimersByTime(500);
    expect(felt, name).toEqual([kind]);
  }
});

it('one switch is for everything that is felt, and answers when it is turned on', () => {
  setFeelsOn(false);
  feel('allin');
  feel('step');
  expect(felt).toEqual([]);
  setFeelsOn(true);
  expect(felt).toEqual(['medium']);
});

it('leaves room between two steps, so a finger that slides fast does not rattle', () => {
  for (let ms = 0; ms < 200; ms += 10) {
    feel('step');
    vi.advanceTimersByTime(10);
  }
  expect(felt).toEqual(['select', 'select', 'select', 'select', 'select']);
});

it('drops a step right behind another feel, but never the end of the slider behind a step', () => {
  feel('step');
  feel('place');
  feel('place');
  feel('step');
  expect(felt).toEqual(['select', 'light']);
});

it('says nothing new when a quick swipe folds right after the cards were armed', () => {
  feel('armed');
  vi.advanceTimersByTime(100);
  feel('fold');
  expect(felt).toEqual(['light']);
  feel('allin');
  expect(felt).toEqual(['light', 'medium']);
  vi.advanceTimersByTime(500);
  felt.length = 0;
  feel('armed');
  vi.advanceTimersByTime(300);
  feel('fold');
  expect(felt).toEqual(['light', 'light']);
});
