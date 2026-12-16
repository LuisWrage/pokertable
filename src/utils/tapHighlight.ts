/**
 * Phone: tap the hero's own hole cards to light the best five-card hand (the touch twin of the desktop hover,
 * utils/bestHandHover.ts). Pure rules, no React / DOM (tests/tapHighlight.test.ts).
 *
 * - A tap on the hero's cards toggles the highlight.
 * - A press anywhere outside the hero-card wrapper ends it (the press itself is never blocked).
 * - The start of a drag-to-fold, a fold, the end of the hand and a new hand end it at once.
 * - Only touch taps count: with a mouse the plain hover highlight keeps working unchanged.
 */

/** A press is a tap when it moved less than this (px) ... */
export const TAP_MAX_MOVE_PX = 12;
/** ... and ended sooner than this (ms). */
export const TAP_MAX_MS = 280;

export interface PressSample {
  /** Total pointer travel since the press (px). */
  dx: number;
  dy: number;
  /** Time since the press (ms). */
  ms: number;
  pointerType: string;
}

/** A short, still touch press on the cards (not the beginning of a drag-to-fold, not a mouse click). */
export function isHeroCardsTap({ dx, dy, ms, pointerType }: PressSample): boolean {
  return pointerType === 'touch' && Math.hypot(dx, dy) < TAP_MAX_MOVE_PX && ms < TAP_MAX_MS;
}

/** The press turned into a drag-to-fold: at least 12px upward. */
export function isDragToFoldStart(dy: number): boolean {
  return dy <= -TAP_MAX_MOVE_PX;
}

export type TapHighlightEvent =
  /** Tap on the hero's own hole cards. */
  | { type: 'tap-cards' }
  /** Press anywhere outside the hero-card wrapper (felt, HUD, an action button, empty space). */
  | { type: 'press-outside' }
  | { type: 'drag-start' }
  | { type: 'fold' }
  | { type: 'hand-end' }
  | { type: 'new-hand' };

/** Next value of the tap highlight. */
export function nextTapHighlight(prev: boolean, ev: TapHighlightEvent): boolean {
  switch (ev.type) {
    case 'tap-cards':
      return !prev;
    case 'press-outside':
    case 'drag-start':
    case 'fold':
    case 'hand-end':
    case 'new-hand':
      return false;
  }
}
