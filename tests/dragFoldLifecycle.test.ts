import { describe, expect, it } from 'vitest';
import {
  FOLD_DRAG_MIN_PX,
  dragForHand,
  heroHandKey,
  idleFoldDrag,
  nextMuckedHand,
  reduceFoldDrag,
  shouldShowMuck,
  type FoldDragEvent,
  type FoldDragState,
  type MuckedHand,
} from '../src/utils/dragFold';
import type { CardCode } from '../shared/types/protocol';

const H1: CardCode[] = ['AS', 'KD'];
const H2: CardCode[] = ['7C', '7H'];
const K1 = heroHandKey('hand-1', H1);
const K2 = heroHandKey('hand-2', H2);

/** Runs a sequence of drag events and collects whether any release asked for a fold. */
function run(start: FoldDragState, events: FoldDragEvent[]) {
  let state = start;
  let folds = 0;
  for (const ev of events) {
    const step = reduceFoldDrag(state, ev);
    state = step.state;
    if (step.fold) folds += 1;
  }
  return { state, folds };
}

const down = (handKey: string, x = 100, y = 600): FoldDragEvent => ({ type: 'down', handKey, pointerId: 1, x, y, enabled: true });
const move = (handKey: string, x: number, y: number, inZone: boolean): FoldDragEvent => ({ type: 'move', handKey, pointerId: 1, x, y, inZone });
const up = (handKey: string, x: number, y: number, inZone: boolean, extra: Partial<Extract<FoldDragEvent, { type: 'up' }>> = {}): FoldDragEvent => ({
  type: 'up',
  handKey,
  pointerId: 1,
  x,
  y,
  inZone,
  heroStatus: 'active',
  isHeroTurn: true,
  ...extra,
});

describe('drag-to-fold lifecycle across hands', () => {
  it('hand 1 drag-fold creates the muck; hand 2 drops it at once, shows the new cards and resets every drag state', () => {
    // Hand 1: a real drag into the centre folds once.
    const hand1 = run(idleFoldDrag(K1), [down(K1), move(K1, 100, 560, false), move(K1, 110, 380, true), up(K1, 110, 380, true)]);
    expect(hand1.folds).toBe(1);
    expect(hand1.state.dropped).not.toBeNull();
    expect(hand1.state.pointerId).toBeNull();

    // Server confirms the fold: the hero's muck pile for hand-1 appears.
    const known: MuckedHand = { handId: 'hand-1', cards: H1 };
    let muck = nextMuckedHand(null, { handId: 'hand-1', status: 'folded', cards: [], known });
    expect(muck).toEqual({ handId: 'hand-1', cards: H1 });
    expect(shouldShowMuck(muck, 'hand-1', 'folded')).toBe(true);

    // Hand 2 is dealt: new handId, new hole cards, status active.
    muck = nextMuckedHand(muck, { handId: 'hand-2', status: 'active', cards: H2, known });
    expect(muck).toBeNull();
    expect(shouldShowMuck(muck, 'hand-2', 'active')).toBe(false);

    // The drag state of hand 1 is invisible to hand 2: no offset, no drop, no hover, no pointer.
    const seen = dragForHand(hand1.state, K2);
    expect(seen).toEqual(idleFoldDrag(K2));
    expect(K2).not.toBe(K1);
  });

  it('even a stale muck object never renders for another hand or while the hero holds live cards', () => {
    const stale: MuckedHand = { handId: 'hand-1', cards: H1 };
    expect(shouldShowMuck(stale, 'hand-2', 'folded')).toBe(false);
    expect(shouldShowMuck(stale, 'hand-1', 'active')).toBe(false);
    // Same handId but the hero holds live cards again (status back to active): dropped.
    expect(nextMuckedHand(stale, { handId: 'hand-1', status: 'active', cards: H1, known: stale })).toBeNull();
  });

  it('a click (< 24px of travel) never folds, even when released inside the centre', () => {
    const r = run(idleFoldDrag(K1), [down(K1, 400, 400), move(K1, 410, 410, true), up(K1, 410 + 0, 410, true)]);
    expect(Math.hypot(10, 10)).toBeLessThan(FOLD_DRAG_MIN_PX);
    expect(r.folds).toBe(0);
    expect(r.state.offset).toBeNull();
    expect(r.state.active).toBe(false);
  });

  it('a drag released outside the centre never folds and springs back', () => {
    const r = run(idleFoldDrag(K1), [down(K1), move(K1, 100, 450, true), up(K1, 100, 450, false)]);
    expect(r.folds).toBe(0);
    expect(r.state).toEqual(idleFoldDrag(K1));
  });

  it('the release hit test wins over a stale "over the zone" from the last move', () => {
    const r = run(idleFoldDrag(K1), [down(K1), move(K1, 100, 380, true), up(K1, 100, 380, false)]);
    expect(r.folds).toBe(0);
  });

  it('never folds off the clock, when already folded or when the press started in another hand', () => {
    const drag = [down(K1), move(K1, 100, 380, true)];
    expect(run(idleFoldDrag(K1), [...drag, up(K1, 100, 380, true, { isHeroTurn: false })]).folds).toBe(0);
    expect(run(idleFoldDrag(K1), [...drag, up(K1, 100, 380, true, { heroStatus: 'folded' })]).folds).toBe(0);
    // The press belongs to hand 1; its release arrives after hand 2 was dealt.
    expect(run(idleFoldDrag(K1), [...drag, up(K2, 100, 380, true)]).folds).toBe(0);
    // A disabled press (not on the clock) does not even start a drag.
    expect(run(idleFoldDrag(K1), [{ ...down(K1), enabled: false } as FoldDragEvent, move(K1, 100, 380, true)]).state.offset).toBeNull();
  });

  it('travel is measured from pointerdown: exactly 24px is a drag, 23px is a click', () => {
    expect(run(idleFoldDrag(K1), [down(K1, 0, 0), up(K1, 0, 24, true)]).folds).toBe(1);
    expect(run(idleFoldDrag(K1), [down(K1, 0, 0), up(K1, 0, 23, true)]).folds).toBe(0);
  });
});
