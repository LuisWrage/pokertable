import { describe, expect, it } from 'vitest';
import { KEYBOARD_MIN_PX, visibleBox } from '../src/utils/visualViewportVars';

describe('visible box under an on-screen keyboard', () => {
  it('no keyboard: the visual viewport is as tall as the layout viewport', () => {
    expect(visibleBox({ innerHeight: 852, vvHeight: 852, vvOffsetTop: 0, vvScale: 1 })).toBeNull();
  });

  it('browser bars moving in and out are not a keyboard', () => {
    expect(visibleBox({ innerHeight: 852, vvHeight: 852 - (KEYBOARD_MIN_PX - 1), vvOffsetTop: 0, vvScale: 1 })).toBeNull();
  });

  it('keyboard open: the box is the part above the keys', () => {
    expect(visibleBox({ innerHeight: 852, vvHeight: 516, vvOffsetTop: 0, vvScale: 1 })).toEqual({ top: 0, height: 516 });
  });

  it('follows the offset when the browser scrolled the visual viewport to the field', () => {
    expect(visibleBox({ innerHeight: 667, vvHeight: 407, vvOffsetTop: 120.4, vvScale: 1 })).toEqual({ top: 120, height: 407 });
  });

  it('a pinch zoom is not a keyboard: the layout stays as it is', () => {
    expect(visibleBox({ innerHeight: 852, vvHeight: 426, vvOffsetTop: 80, vvScale: 2 })).toBeNull();
  });
});
