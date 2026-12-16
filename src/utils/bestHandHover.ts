/**
 * Best-hand highlight sources: the hand-strength label (HandReadout) and the hero's own hole cards.
 * Pure rules (no React, no DOM) so the hover lifecycle can be unit tested (tests/bestHandHover.test.ts).
 *
 * Invariants:
 * 1. One derived switch for both sources: the highlight looks identical whether the pointer rests on the label
 *    or on the hero's cards.
 * 2. Hero-card hover only comes from a hovering pointer (mouse / pen), never from touch: a tap or swipe can
 *    never leave a sticky highlight behind.
 * 3. Drag-to-fold wins: while a real drag runs (>= 24px travel) the highlight is off; when the drag ends
 *    (dropped back or folded) the hero-card hover starts from false again.
 * 4. A new hand, a fold or leaving the seat clears the hero-card hover at once.
 */

export interface BestHandHighlightInput {
  /** Label hovered (mouse), keyboard focused or pinned by tap. */
  isHoveringHandRank: boolean;
  /** Hero's hole-card wrapper hovered by a non-touch pointer. */
  isHoveringHeroCards: boolean;
  /** A real drag-to-fold is running. */
  isDraggingToFold: boolean;
  /** The hero holds cards with an evaluated best hand (label text exists). */
  hasEvaluatedBestHand: boolean;
  /** Phone: the hero tapped their own hole cards (utils/tapHighlight.ts); stays until the next tap / press outside. */
  isTapHighlighted?: boolean;
}

export function deriveBestHandHighlight({
  isHoveringHandRank,
  isHoveringHeroCards,
  isDraggingToFold,
  hasEvaluatedBestHand,
  isTapHighlighted = false,
}: BestHandHighlightInput): boolean {
  return !isDraggingToFold && hasEvaluatedBestHand && (isHoveringHandRank || isHoveringHeroCards || isTapHighlighted);
}

export type HeroCardsHoverEvent =
  | { type: 'enter'; pointerType: string }
  | { type: 'leave'; pointerType: string }
  /** Drag-to-fold became active (or ended): the hover state restarts from false. */
  | { type: 'drag' }
  /** New hand, hero folded, hero left the seat, cards gone. */
  | { type: 'reset' };

/** Next value of `isHoveringHeroCards`. */
export function nextHeroCardsHover(prev: boolean, ev: HeroCardsHoverEvent): boolean {
  switch (ev.type) {
    case 'enter':
      return ev.pointerType === 'touch' ? prev : true;
    case 'leave':
      return ev.pointerType === 'touch' ? prev : false;
    case 'drag':
    case 'reset':
      return false;
  }
}

/** Grace (ms) before the highlight clears after a hover ends, so moving between cards and label never flickers. */
export const BEST_HAND_LEAVE_GRACE_MS = 90;
