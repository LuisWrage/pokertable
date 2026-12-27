import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { nextTurnRingState, paintedProgress, turnProgress } from '../src/utils/turnHandoff';

describe('soft turn hand-over', () => {
  it('a seat that was never on the clock shows nothing and never plays a fade-out', () => {
    expect(nextTurnRingState('never', false)).toBe('never');
  });

  it('on the clock -> on; turn moves on -> off (fade-out); back on the clock -> on again', () => {
    expect(nextTurnRingState('never', true)).toBe('on');
    expect(nextTurnRingState('on', false)).toBe('off');
    expect(nextTurnRingState('off', false)).toBe('off');
    expect(nextTurnRingState('off', true)).toBe('on');
  });

  it('comes and leaves in the times of the design, leaving is the shorter way', () => {
    const css = readFileSync('src/styles/seats.css', 'utf8');
    expect(css).toMatch(/\.kyoto-timer-ring\.is-on \{ animation: kyoto-turn-in var\(--dur-enter\)/);
    expect(css).toMatch(/\.kyoto-timer-ring\.is-off \{ animation: kyoto-turn-out var\(--dur-leave\)/);
  });

  it('progress runs from 1 to 0 over the turn; no clock means a full ring', () => {
    expect(turnProgress(10_000, 10, 0)).toBe(1);
    expect(turnProgress(10_000, 10, 7_500)).toBeCloseTo(0.25, 6);
    expect(turnProgress(10_000, 10, 12_000)).toBe(0);
    expect(turnProgress(null, 10, 5_000)).toBe(1);
  });

  it('while fading out the ring keeps its last painted progress (never snaps back to 100 %)', () => {
    // Live at 37 %, then the turn moves on: the seat gets deadline null, which alone would read as 1.
    expect(paintedProgress(true, 0.37, null)).toBe(0.37);
    expect(paintedProgress(false, turnProgress(null, 10, 0), 0.37)).toBe(0.37);
    // Never painted: full ring (it is invisible anyway).
    expect(paintedProgress(false, 1, null)).toBe(1);
  });
});
