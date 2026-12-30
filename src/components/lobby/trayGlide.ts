import { DUR, EASE_GLIDE } from '../../config/motion';
import { prefersReducedMotion } from '../../hooks/useReducedMotion';

/** Where the menu is a pane of glass (lobbyMenu.css): everywhere but on a phone low on its side. */
const PANE = '(min-height: 521px), (orientation: portrait)';
const GLIDE_ID = 'lc-pane-glide';
export const EASING = `cubic-bezier(${EASE_GLIDE.join(', ')})`;

/** An element comes to its place from `by` px further down. */
export function slide(el: Element, by: number, id = ''): void {
  el.animate([{ transform: `translateY(${by}px)` }, { transform: 'translateY(0)' }], { id, duration: DUR.sheet * 1000, easing: EASING });
}

/**
 * The pane has a new upper edge: it glides there from `fromTop` (px from the top of the window), its height is never
 * animated. A glide that is still running is taken over. Returns the way it goes, 0 where it does not move.
 */
export function glidePane(pane: Element, fromTop: number): number {
  for (const running of pane.getAnimations()) if (running.id === GLIDE_ID) running.cancel();
  if (prefersReducedMotion() || !window.matchMedia(PANE).matches) return 0;
  const by = fromTop - pane.getBoundingClientRect().top;
  if (by) slide(pane, by, GLIDE_ID);
  return by;
}
