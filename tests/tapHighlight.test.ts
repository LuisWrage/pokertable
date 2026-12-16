import { describe, expect, it } from 'vitest';
import { deriveBestHandHighlight } from '../src/utils/bestHandHover';
import { TAP_MAX_MOVE_PX, TAP_MAX_MS, isDragToFoldStart, isHeroCardsTap, nextTapHighlight, type TapHighlightEvent } from '../src/utils/tapHighlight';

const play = (events: TapHighlightEvent[], start = false) => events.reduce(nextTapHighlight, start);

describe('phone tap-to-highlight on the hero\'s own cards', () => {
  it('a tap on the cards turns the highlight on, a second tap turns it off (toggle)', () => {
    expect(play([{ type: 'tap-cards' }])).toBe(true);
    expect(play([{ type: 'tap-cards' }, { type: 'tap-cards' }])).toBe(false);
    expect(play([{ type: 'tap-cards' }, { type: 'tap-cards' }, { type: 'tap-cards' }])).toBe(true);
  });

  it('a press anywhere outside the hero cards dismisses it', () => {
    expect(play([{ type: 'tap-cards' }, { type: 'press-outside' }])).toBe(false);
    // ... and stays off when nothing was lit.
    expect(play([{ type: 'press-outside' }])).toBe(false);
  });

  it('drag-to-fold start, fold, hand end and a new hand reset it at once', () => {
    for (const type of ['drag-start', 'fold', 'hand-end', 'new-hand'] as const) {
      expect(play([{ type: 'tap-cards' }, { type }]), type).toBe(false);
    }
  });

  it('after a reset the next tap lights it again', () => {
    expect(play([{ type: 'tap-cards' }, { type: 'new-hand' }, { type: 'tap-cards' }])).toBe(true);
  });

  it('only a short, still touch press is a tap (< 12px, < 280ms)', () => {
    expect(TAP_MAX_MOVE_PX).toBe(12);
    expect(TAP_MAX_MS).toBe(280);
    expect(isHeroCardsTap({ dx: 2, dy: -3, ms: 90, pointerType: 'touch' })).toBe(true);
    expect(isHeroCardsTap({ dx: 0, dy: -12, ms: 90, pointerType: 'touch' })).toBe(false);
    expect(isHeroCardsTap({ dx: 9, dy: 9, ms: 90, pointerType: 'touch' })).toBe(false);
    expect(isHeroCardsTap({ dx: 0, dy: 0, ms: 280, pointerType: 'touch' })).toBe(false);
  });

  it('mouse and pen never toggle it: the desktop hover highlight stays as it is', () => {
    expect(isHeroCardsTap({ dx: 0, dy: 0, ms: 60, pointerType: 'mouse' })).toBe(false);
    expect(isHeroCardsTap({ dx: 0, dy: 0, ms: 60, pointerType: 'pen' })).toBe(false);
  });

  it('a drag-to-fold starts at 12px of upward travel', () => {
    expect(isDragToFoldStart(-11.9)).toBe(false);
    expect(isDragToFoldStart(-12)).toBe(true);
    expect(isDragToFoldStart(30)).toBe(false);
  });

  it('feeds the same derived switch as the desktop hover', () => {
    const base = { isHoveringHandRank: false, isHoveringHeroCards: false, isDraggingToFold: false, hasEvaluatedBestHand: true };
    expect(deriveBestHandHighlight(base)).toBe(false);
    expect(deriveBestHandHighlight({ ...base, isTapHighlighted: true })).toBe(true);
    expect(deriveBestHandHighlight({ ...base, isTapHighlighted: true, isDraggingToFold: true })).toBe(false);
    expect(deriveBestHandHighlight({ ...base, isTapHighlighted: true, hasEvaluatedBestHand: false })).toBe(false);
  });
});
