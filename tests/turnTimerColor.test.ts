import { describe, expect, it } from 'vitest';
import { getTurnTimerColor } from '../src/utils/turnTimerColor';

const rgb = (p: number) => {
  const c = getTurnTimerColor(p);
  return [c.r, c.g, c.b];
};

describe('getTurnTimerColor', () => {
  it('is clear white for the first part of the turn', () => {
    expect(rgb(1)).toEqual([255, 255, 255]);
    expect(rgb(0.8)).toEqual([255, 255, 255]);
    expect(rgb(0.6)).toEqual([255, 255, 255]);
    expect(rgb(0.55)).toEqual([255, 255, 255]);
  });

  it('reaches warm yellow #F3D25B at 0.34', () => {
    expect(rgb(0.34)).toEqual([0xf3, 0xd2, 0x5b]);
  });

  it('reaches kyoto orange #E67E2B at 0.16', () => {
    expect(rgb(0.16)).toEqual([0xe6, 0x7e, 0x2b]);
  });

  it('ends in crimson red #D93830 at 0', () => {
    expect(rgb(0)).toEqual([0xd9, 0x38, 0x30]);
  });

  it('blends linearly between the stops (no jumps)', () => {
    // halfway white -> yellow
    const mid = rgb((0.55 + 0.34) / 2);
    expect(mid[0]).toBe(Math.round((255 + 0xf3) / 2));
    expect(mid[1]).toBe(Math.round((255 + 0xd2) / 2));
    expect(mid[2]).toBe(Math.round((255 + 0x5b) / 2));
    // monotone fade of the blue channel while the time runs out
    let last = 256;
    for (let p = 1; p >= 0; p -= 0.01) {
      const b = rgb(p)[2]!;
      expect(b).toBeLessThanOrEqual(last + 1);
      last = b;
    }
    // tiny steps give tiny colour changes
    for (let p = 0; p < 1; p += 0.005) {
      const a = rgb(p);
      const b = rgb(p + 0.005);
      expect(Math.abs(a[0]! - b[0]!) + Math.abs(a[1]! - b[1]!) + Math.abs(a[2]! - b[2]!)).toBeLessThan(12);
    }
  });

  it('clamps progress outside [0, 1]', () => {
    expect(rgb(1.7)).toEqual(rgb(1));
    expect(rgb(-0.4)).toEqual(rgb(0));
    expect(rgb(Number.NaN)).toEqual(rgb(1));
  });

  it('returns css and a glow in the same colour', () => {
    const c = getTurnTimerColor(0.16);
    expect(c.css).toBe('rgb(230, 126, 43)');
    expect(c.glow).toContain('rgba(230, 126, 43, 0.58)');
    expect(c.glow).toContain('rgba(230, 126, 43, 0.26)');
  });
});
