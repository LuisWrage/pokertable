import { describe, expect, it } from 'vitest';
import { TURN_FADE_IN_MS, TURN_FADE_OUT_MS, nextTurnRingState, paintedProgress, turnProgress } from '../src/utils/turnHandoff';
import { tileRingPath } from '../src/components/mobile/MobileSeatTile';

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

  it('fades in over 220ms and out within 180..220ms', () => {
    expect(TURN_FADE_IN_MS).toBe(220);
    expect(TURN_FADE_OUT_MS).toBeGreaterThanOrEqual(180);
    expect(TURN_FADE_OUT_MS).toBeLessThanOrEqual(220);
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

  it('the phone tile ring starts at 12 o\'clock (top centre) and closes its path', () => {
    const d = tileRingPath(76, 46, 10);
    expect(d.startsWith('M 38 0 ')).toBe(true);
    expect(d.endsWith('Z')).toBe(true);
    // Clockwise: first leg runs right along the top edge.
    expect(d).toContain('H 66');
  });
});
