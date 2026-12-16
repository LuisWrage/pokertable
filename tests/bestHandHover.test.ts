import { describe, expect, it } from 'vitest';
import {
  deriveBestHandHighlight,
  nextHeroCardsHover,
  type BestHandHighlightInput,
  type HeroCardsHoverEvent,
} from '../src/utils/bestHandHover';
import { FOLD_DRAG_MIN_PX, heroHandKey, idleFoldDrag, reduceFoldDrag } from '../src/utils/dragFold';

const base: BestHandHighlightInput = {
  isHoveringHandRank: false,
  isHoveringHeroCards: false,
  isDraggingToFold: false,
  hasEvaluatedBestHand: true,
};

const run = (events: HeroCardsHoverEvent[], start = false) => events.reduce(nextHeroCardsHover, start);

describe('best-hand highlight: label and hero cards share one switch', () => {
  it('is off without any hover', () => {
    expect(deriveBestHandHighlight(base)).toBe(false);
  });

  it('turns on when hovering the hand-strength label', () => {
    expect(deriveBestHandHighlight({ ...base, isHoveringHandRank: true })).toBe(true);
  });

  it('turns on when hovering the hero hole cards with a mouse', () => {
    const isHoveringHeroCards = run([{ type: 'enter', pointerType: 'mouse' }]);
    expect(deriveBestHandHighlight({ ...base, isHoveringHeroCards })).toBe(true);
  });

  it('stays on while the pointer moves from the cards to the label', () => {
    const cards = run([{ type: 'enter', pointerType: 'mouse' }, { type: 'leave', pointerType: 'mouse' }]);
    expect(deriveBestHandHighlight({ ...base, isHoveringHeroCards: cards, isHoveringHandRank: true })).toBe(true);
  });

  it('stays off without an evaluated best hand', () => {
    expect(deriveBestHandHighlight({ ...base, isHoveringHandRank: true, hasEvaluatedBestHand: false })).toBe(false);
    expect(deriveBestHandHighlight({ ...base, isHoveringHeroCards: true, hasEvaluatedBestHand: false })).toBe(false);
  });
});

describe('hero-card hover: touch, drag-to-fold and lifecycle', () => {
  it('never turns on from a touch pointer', () => {
    const isHoveringHeroCards = run([{ type: 'enter', pointerType: 'touch' }]);
    expect(isHoveringHeroCards).toBe(false);
    expect(deriveBestHandHighlight({ ...base, isHoveringHeroCards })).toBe(false);
  });

  it('accepts a pen like a mouse and clears on leave', () => {
    expect(run([{ type: 'enter', pointerType: 'pen' }])).toBe(true);
    expect(run([{ type: 'enter', pointerType: 'pen' }, { type: 'leave', pointerType: 'pen' }])).toBe(false);
  });

  it('is hidden by an active drag-to-fold, from the label as well as from the cards', () => {
    expect(deriveBestHandHighlight({ ...base, isHoveringHeroCards: true, isDraggingToFold: true })).toBe(false);
    expect(deriveBestHandHighlight({ ...base, isHoveringHandRank: true, isDraggingToFold: true })).toBe(false);
  });

  it('only a real drag (>= 24px) counts as dragging, and its end restarts the card hover from false', () => {
    const key = heroHandKey('hand-1', ['AS', 'KD']);
    let s = reduceFoldDrag(idleFoldDrag(key), { type: 'down', handKey: key, pointerId: 1, x: 0, y: 0, enabled: true }).state;
    s = reduceFoldDrag(s, { type: 'move', handKey: key, pointerId: 1, x: FOLD_DRAG_MIN_PX - 1, y: 0, inZone: false }).state;
    expect(s.active).toBe(false);
    expect(deriveBestHandHighlight({ ...base, isHoveringHeroCards: true, isDraggingToFold: s.active })).toBe(true);
    s = reduceFoldDrag(s, { type: 'move', handKey: key, pointerId: 1, x: FOLD_DRAG_MIN_PX, y: 0, inZone: false }).state;
    expect(s.active).toBe(true);
    expect(deriveBestHandHighlight({ ...base, isHoveringHeroCards: true, isDraggingToFold: s.active })).toBe(false);
    // Dropped outside the centre: the drag ends and the card hover is reset.
    expect(run([{ type: 'enter', pointerType: 'mouse' }, { type: 'drag' }])).toBe(false);
  });

  it('resets on a new hand, a fold or leaving the seat', () => {
    expect(run([{ type: 'enter', pointerType: 'mouse' }, { type: 'reset' }])).toBe(false);
    expect(nextHeroCardsHover(true, { type: 'reset' })).toBe(false);
  });
});
