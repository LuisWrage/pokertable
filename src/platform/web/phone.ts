import type { Haptic } from '../types';

export type { Haptic };
/** What the device in the hand can do beside showing the page. */

/** A browser only knows how long: one short vibration each, the longer the stronger it feels. */
const MS: Record<Haptic, number> = { select: 6, light: 12, medium: 24, success: 40, warning: 32 };

/** A phone or tablet whose browser can vibrate (Android; iPhone browsers cannot). */
export const canVibrate: boolean = typeof navigator !== 'undefined' && 'vibrate' in navigator && matchMedia('(pointer: coarse)').matches;

/** A browser refuses it, with an error in its log, until the page has been touched once. */
export function touch(haptic: Haptic): void {
  if (navigator.userActivation?.hasBeenActive === false) return;
  navigator.vibrate?.(MS[haptic]);
}

/** There is never a browser around the page. An installed website says so by itself. */
export const ownsScreen: boolean = false;

/** At a table the screen stays on although nobody touches it. A browser decides that for itself. */
export function keepAwake(_on: boolean): void {}

/** Nothing lies over a page in a browser. */
export function uncover(): void {}
