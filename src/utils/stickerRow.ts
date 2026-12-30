/**
 * Phone sticker row (portrait): pure geometry of the one line above the action buttons, no DOM.
 * The finger can press the row (or the trigger) and slide along it; the stickers near the finger rise.
 */

/** Width of one target: 44px and more, but never wider than this. */
const ROW_EDGE_PX = 20;
const ROW_MIN_ITEM_PX = 44;
export const ROW_MAX_ITEM_PX = 50;
export const ROW_H_PX = 52;
/** Free floor between the row and the action buttons (px). */
export const ROW_GAP_PX = 4;
/** Air between the row and the lifted table (the own stool stands closest). */
export const ROW_AIR_PX = 8;
/** The sent sticker flies this long; then its table sticker takes over on the same spot, in the same size (ms). */
export const FLIGHT_MS = 340;
/**
 * After landing it stands there for the table sticker, long enough for a slow phone or server, then fades under it
 * (ms). Both together end before the table sticker starts to rise (30 % of its life, `m-sticker-stay`).
 */
export const LANDED_HOLD_MS = 420;
export const LANDED_FADE_MS = 180;
/** How far above / below the row a sliding finger still holds its sticker (px): the thumb covers the row itself. */
const HOLD_ABOVE_PX = 64;
const HOLD_BELOW_PX = 22;
/** Extra size of the sticker right under the finger, and how many targets the swell reaches to each side. */
const SWELL = 0.42;
const SWELL_REACH = 1.6;

/** Resting tilt (deg): the stickers lie like real ones that were put down by hand, never in a rigid grid. */
export const ROW_TILT = [-4, 3, -2, 4, -3, 2, -4, 3] as const;

export interface RowBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** From one edge of the interface to the other (--edge), and further out only where a finger needs it. */
export function rowWidth(screen: number, count: number): number {
  return Math.min(screen - 4, Math.max(screen - 2 * ROW_EDGE_PX, count * ROW_MIN_ITEM_PX), count * ROW_MAX_ITEM_PX);
}

/** Index of the sticker a finger at (x, y) holds, or null when it is off the row (letting go there sends nothing). */
export function stickerAt(box: RowBox, count: number, x: number, y: number): number | null {
  if (count === 0 || box.width <= 0) return null;
  if (y < box.top - HOLD_ABOVE_PX || y > box.top + box.height + HOLD_BELOW_PX) return null;
  const i = Math.floor(((x - box.left) / box.width) * count);
  return i < 0 || i >= count ? null : i;
}

/** Scale of sticker `i` while a finger is at `x`: a soft hill around the finger, flat beyond its reach. */
export function swellAt(box: RowBox, count: number, i: number, x: number): number {
  const w = box.width / count;
  const d = Math.abs(x - (box.left + (i + 0.5) * w)) / w;
  if (d >= SWELL_REACH) return 1;
  return 1 + SWELL * Math.cos((d / SWELL_REACH) * (Math.PI / 2)) ** 2;
}

/** A flight that never reports back (tab in the background) holds the table sticker up no longer than this (ms). */
export const FLIGHT_LOST_MS = 900;

/** The sticker that last left the row (times from performance.now()). */
export interface SentSticker {
  id: string;
  at: number;
  landedAt?: number;
}

/**
 * Is the flown sticker still to be seen? Then the table sticker takes over from it on landing; otherwise (another
 * player, the keyboard, a slow server) it pops in as usual.
 */
export function isFlying(sent: SentSticker | null, emojiId: string, now: number): boolean {
  if (!sent || sent.id !== emojiId) return false;
  return sent.landedAt === undefined ? now - sent.at < FLIGHT_LOST_MS : now - sent.landedAt < LANDED_HOLD_MS + LANDED_FADE_MS;
}
