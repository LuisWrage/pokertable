import type { CardCode, PublicSeatState } from '../../shared/types/protocol';

/**
 * Hero drag-to-fold + private muck: pure state rules (no React, no DOM), so the hand-to-hand lifecycle can be
 * unit tested (tests/dragFoldLifecycle.test.ts).
 *
 * Invariants:
 * 1. Every hand has its own identity (handId + the hero's hole cards). Drag state and the muck pile of an
 *    earlier hand never survive into the next one.
 * 2. The muck pile only shows while the hero has folded in the CURRENT hand.
 * 3. A fold is only sent for a real, deliberate drag: hero on the clock and not folded, pointer travel of at
 *    least 24px from pointerdown, released inside the centre drop zone (hit-tested on the pointerup itself).
 *    A click never folds, and the muck pile has no fold handler at all.
 */

/** Minimum pointer travel (px) from pointerdown before a press counts as a drag (and may fold). */
export const FOLD_DRAG_MIN_PX = 24;

type HeroStatus = PublicSeatState['status'] | null | undefined;

export interface Pt {
  x: number;
  y: number;
}

/** Identity of the hero's hand on the felt: a new hand or new hole cards always produce a new key. */
export function heroHandKey(handId: string, cards: ReadonlyArray<CardCode | string | null | undefined> | null | undefined): string {
  return `hero-hand-${handId}-${(cards ?? []).filter(Boolean).join('')}`;
}

/* ------------------------------------------ muck pile ------------------------------------------ */

export interface MuckedHand {
  handId: string;
  cards: CardCode[];
}

export interface HeroHandSnapshot {
  handId: string;
  status: HeroStatus;
  /** The hero's current hole cards (empty between hands / before the deal). */
  cards: CardCode[];
  /** Last known live cards of the hero (remembered before the fold, the server hides nothing from the owner). */
  known: MuckedHand | null;
}

/**
 * Next muck pile state. Dropped at once when the hand changes or the hero holds live (unfolded) cards again;
 * created when the hero folded in the current hand and their cards of this hand are known.
 */
export function nextMuckedHand(prev: MuckedHand | null, snap: HeroHandSnapshot): MuckedHand | null {
  const liveAgain = snap.status !== 'folded' && snap.cards.length > 0;
  if (prev && (prev.handId !== snap.handId || liveAgain || snap.status !== 'folded')) prev = null;
  if (!prev && snap.status === 'folded' && snap.known && snap.known.handId === snap.handId && snap.known.cards.length >= 2) {
    return { handId: snap.handId, cards: snap.known.cards.slice(0, 2) };
  }
  return prev;
}

/** Render gate for the muck pile: only the hero's own fold of the CURRENT hand. */
export function shouldShowMuck(muck: MuckedHand | null, currentHandId: string, status: HeroStatus): muck is MuckedHand {
  return muck !== null && muck.handId === currentHandId && status === 'folded';
}

/* ------------------------------------------ drag state ----------------------------------------- */

export interface FoldDragState {
  /** heroHandKey of the hand this drag belongs to. A state of another hand is treated as idle. */
  handKey: string;
  pointerId: number | null;
  origin: Pt | null;
  /** Current card offset while dragging (px), null when not dragging. */
  offset: Pt | null;
  /** The press has travelled >= FOLD_DRAG_MIN_PX: a real drag. */
  active: boolean;
  /** The dragged cards are over the centre drop zone (shows the Fold hint). */
  overZone: boolean;
  /** Offset where the cards were dropped for a sent fold (they fade out from there). */
  dropped: Pt | null;
}

export function idleFoldDrag(handKey: string): FoldDragState {
  return { handKey, pointerId: null, origin: null, offset: null, active: false, overZone: false, dropped: null };
}

/** The drag state as seen by the hand `handKey`: anything left from another hand reads as idle. */
export function dragForHand(state: FoldDragState, handKey: string): FoldDragState {
  return state.handKey === handKey ? state : idleFoldDrag(handKey);
}

export type FoldDragEvent =
  | { type: 'down'; handKey: string; pointerId: number; x: number; y: number; enabled: boolean }
  | { type: 'move'; handKey: string; pointerId: number; x: number; y: number; inZone: boolean }
  | { type: 'up'; handKey: string; pointerId: number; x: number; y: number; inZone: boolean; heroStatus: HeroStatus; isHeroTurn: boolean }
  | { type: 'cancel'; handKey: string }
  | { type: 'reset'; handKey: string };

export interface FoldDragStep {
  state: FoldDragState;
  /** True exactly once: the release that must send the regular fold action. */
  fold: boolean;
}

const travel = (origin: Pt, x: number, y: number) => Math.hypot(x - origin.x, y - origin.y);

/** Pure drag-to-fold state machine. */
export function reduceFoldDrag(prevState: FoldDragState, ev: FoldDragEvent): FoldDragStep {
  const s = dragForHand(prevState, ev.handKey);
  switch (ev.type) {
    case 'reset':
    case 'cancel':
      return { state: idleFoldDrag(ev.handKey), fold: false };
    case 'down':
      if (!ev.enabled || s.dropped) return { state: s, fold: false };
      return {
        state: { ...idleFoldDrag(ev.handKey), pointerId: ev.pointerId, origin: { x: ev.x, y: ev.y } },
        fold: false,
      };
    case 'move': {
      if (s.pointerId !== ev.pointerId || !s.origin) return { state: s, fold: false };
      const active = s.active || travel(s.origin, ev.x, ev.y) >= FOLD_DRAG_MIN_PX;
      if (!active) return { state: s, fold: false };
      return {
        state: { ...s, active, offset: { x: ev.x - s.origin.x, y: ev.y - s.origin.y }, overZone: ev.inZone },
        fold: false,
      };
    }
    case 'up': {
      if (s.pointerId !== ev.pointerId || !s.origin) return { state: idleFoldDrag(ev.handKey), fold: false };
      const fold =
        ev.heroStatus !== 'folded' &&
        ev.heroStatus !== null &&
        ev.heroStatus !== undefined &&
        ev.isHeroTurn === true &&
        travel(s.origin, ev.x, ev.y) >= FOLD_DRAG_MIN_PX &&
        ev.inZone;
      if (!fold) return { state: idleFoldDrag(ev.handKey), fold: false };
      return {
        state: { ...idleFoldDrag(ev.handKey), dropped: { x: ev.x - s.origin.x, y: ev.y - s.origin.y } },
        fold: true,
      };
    }
  }
}
