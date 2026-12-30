import { describe, expect, it } from 'vitest';
import { SWIPE_FOLD_PX, acceptsPointer, feelsArmed, isArmed, swipeFolds, type SwipeEndKind, type SwipeGesture } from '../src/utils/swipeFold';

const g: SwipeGesture = { pointerId: 7, startY: 600, turnKey: 'h1:4' };
const now = { turnKey: 'h1:4', canFold: true, visible: true };
const end = (kind: SwipeEndKind, dy: number, pointerId = 7) => ({ kind, pointerId, clientY: 600 + dy });

describe('swipe up to fold', () => {
  it('folds only past the threshold on a real pointerup', () => {
    expect(SWIPE_FOLD_PX).toBe(48);
    expect(swipeFolds(g, end('up', -47), now)).toBe(false);
    expect(swipeFolds(g, end('up', -48), now)).toBe(true);
    expect(swipeFolds(g, end('up', -65), now)).toBe(true);
    expect(swipeFolds(g, end('up', 65), now)).toBe(false);
  });

  it('never folds when the gesture is aborted, however far it went', () => {
    for (const kind of ['cancel', 'lost-capture', 'layout', 'pause', 'hidden', 'turn-lost', 'unmount'] as const) {
      expect(swipeFolds(g, end(kind, -65), now), kind).toBe(false);
    }
  });

  it('checks turn, pause and visibility at the moment of release', () => {
    expect(swipeFolds(g, end('up', -65), { ...now, canFold: false })).toBe(false);
    expect(swipeFolds(g, end('up', -65), { ...now, visible: false })).toBe(false);
    expect(swipeFolds(g, end('up', -65), { ...now, turnKey: 'h1:5' })).toBe(false);
    expect(swipeFolds(g, end('up', -65), { ...now, turnKey: 'h2:4' })).toBe(false);
  });

  it('ignores a foreign pointer and a release without a gesture', () => {
    expect(swipeFolds(g, end('up', -65, 8), now)).toBe(false);
    expect(swipeFolds(null, end('up', -65), now)).toBe(false);
    expect(acceptsPointer(g, 8)).toBe(false);
    expect(acceptsPointer(g, 7)).toBe(true);
    expect(acceptsPointer(null, 8)).toBe(true);
  });

  it('is felt as armed until the finger has clearly gone back, while the fold keeps its threshold', () => {
    expect(feelsArmed(false, g, 600 - 47)).toBe(false);
    expect(feelsArmed(false, g, 600 - 48)).toBe(true);
    expect(feelsArmed(true, g, 600 - 41)).toBe(true);
    expect(isArmed(g, 600 - 41)).toBe(false);
    expect(feelsArmed(true, g, 600 - 39)).toBe(false);
    expect(feelsArmed(true, null, 600 - 65)).toBe(false);
  });

  it('arms exactly at the threshold', () => {
    expect(isArmed(g, 600 - 47)).toBe(false);
    expect(isArmed(g, 600 - 48)).toBe(true);
    expect(isArmed(null, 0)).toBe(false);
  });
});
