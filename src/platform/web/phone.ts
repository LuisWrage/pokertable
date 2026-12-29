import type { Strength } from '../types';

export type { Strength };
/** What the device in the hand can do beside showing the page. */

/** A browser only knows how long: the longer, the stronger it feels. */
const MS: Record<Strength, number> = { tick: 6, light: 12, firm: 24, strong: 42 };

/** A phone or tablet whose browser can vibrate (Android; iPhone browsers cannot). */
export const canVibrate: boolean = typeof navigator !== 'undefined' && 'vibrate' in navigator && matchMedia('(pointer: coarse)').matches;

export function touch(strength: Strength): void {
  navigator.vibrate?.(MS[strength]);
}

/** There is never a browser around the page. An installed website says so by itself. */
export const ownsScreen: boolean = false;

/** At a table the screen stays on although nobody touches it. A browser decides that for itself. */
export function keepAwake(_on: boolean): void {}

/** Nothing lies over a page in a browser. */
export function uncover(): void {}
