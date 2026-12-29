/**
 * Swipe-up-to-fold on the hero's own cards (phone). Pure rules, no React / DOM (tests/swipeFold.test.ts).
 *
 * A fold is a game action, so only one thing may send it: a real `pointerup` of the very pointer that started the
 * gesture, at least SWIPE_FOLD_PX above its start, in the same hand and the same still valid turn. Everything else
 * that ends a gesture (pointercancel, a lost pointer capture, a layout change, a pause, a hidden tab, the turn
 * passing on) ends it without an action.
 */

/** Swipe up at least this far (px) and let go to fold; a tap never folds. */
export const SWIPE_FOLD_PX = 48;

export interface SwipeGesture {
  pointerId: number;
  startY: number;
  /** Hand and decision point the gesture started in (`handId:actionSeq`). */
  turnKey: string;
}

/** How a gesture ended. Only 'up' can fold. */
export type SwipeEndKind = 'up' | 'cancel' | 'lost-capture' | 'layout' | 'pause' | 'hidden' | 'turn-lost' | 'unmount';

export interface SwipeEnd {
  kind: SwipeEndKind;
  pointerId: number;
  clientY: number;
}

export interface SwipeNow {
  /** Current decision point (`handId:actionSeq`). */
  turnKey: string;
  /** Hero is on the clock right now, the table is not paused and the hand is live. */
  canFold: boolean;
  /** The page is visible. */
  visible: boolean;
}

/** A second finger never takes over a running gesture. */
export function acceptsPointer(active: SwipeGesture | null, pointerId: number): boolean {
  return active === null || active.pointerId === pointerId;
}

export function isArmed(g: SwipeGesture | null, clientY: number): boolean {
  return g !== null && clientY - g.startY <= -SWIPE_FOLD_PX;
}

/** What is felt lets go later than it took hold: a finger resting at the threshold does not rattle. */
const FELT_UNTIL_PX = 40;

/** Whether the hand feels the cards as armed. The fold itself only asks `isArmed`. */
export function feelsArmed(before: boolean, g: SwipeGesture | null, clientY: number): boolean {
  return isArmed(g, clientY) || (before && g !== null && clientY - g.startY <= -FELT_UNTIL_PX);
}

/** True only for the one ending that may send a fold. */
export function swipeFolds(g: SwipeGesture | null, end: SwipeEnd, now: SwipeNow): boolean {
  if (!g) return false;
  if (end.kind !== 'up') return false;
  if (end.pointerId !== g.pointerId) return false;
  if (!now.canFold || !now.visible) return false;
  if (now.turnKey !== g.turnKey) return false;
  return isArmed(g, end.clientY);
}
