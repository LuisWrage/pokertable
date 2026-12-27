/** What the device in the hand can do beside showing the page. */

/** One short, quiet buzz. */
const BUZZ_MS = 35;
const TICK_MS = 6;

/** A phone or tablet whose browser can vibrate (Android; iPhone browsers cannot). */
export const canVibrate: boolean = typeof navigator !== 'undefined' && 'vibrate' in navigator && matchMedia('(pointer: coarse)').matches;

/** It is the player's turn. */
export function buzz(): void {
  navigator.vibrate(BUZZ_MS);
}

/** The finger reached the next thing in a row. Barely there. */
export function tick(): void {
  navigator.vibrate?.(TICK_MS);
}

/** There is never a browser around the page. An installed website says so by itself. */
export const ownsScreen: boolean = false;

/** At a table the screen stays on although nobody touches it. A browser decides that for itself. */
export function keepAwake(_on: boolean): void {}
