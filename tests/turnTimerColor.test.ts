import { describe, expect, it } from 'vitest';
import { URGENT_SECS, isUrgent, secondsLeft } from '../src/utils/turnTimerColor';

describe('the colour of the turn clock', () => {
  it('is yellow until the last five seconds and red from there on', () => {
    expect(URGENT_SECS).toBe(5);
    expect(isUrgent(30_000, 0)).toBe(false);
    expect(isUrgent(30_000, 24_999)).toBe(false);
    expect(isUrgent(30_000, 25_000)).toBe(true);
    expect(isUrgent(30_000, 29_999)).toBe(true);
    expect(isUrgent(30_000, 31_000)).toBe(true);
  });

  it('turns together with the number', () => {
    for (let now = 0; now <= 30_000; now += 100) expect(isUrgent(30_000, now)).toBe(secondsLeft(30_000, now) <= URGENT_SECS);
  });

  it('counts whole seconds down to zero', () => {
    expect(secondsLeft(30_000, 0)).toBe(30);
    expect(secondsLeft(30_000, 1)).toBe(30);
    expect(secondsLeft(30_000, 1_000)).toBe(29);
    expect(secondsLeft(30_000, 40_000)).toBe(0);
  });

  it('a seat without a clock stays yellow', () => {
    expect(isUrgent(null, 1_000_000)).toBe(false);
  });
});
