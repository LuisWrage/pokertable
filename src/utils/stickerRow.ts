/**
 * Phone sticker row (portrait): pure geometry of the one line above the action buttons, no DOM.
 * The finger can press the row (or the trigger) and slide along it; the stickers near the finger rise.
 */

/** Width of one target: 44px and more, but never wider than this. */
export const ROW_MAX_ITEM_PX = 50;
export const ROW_H_PX = 52;
/** Free floor between the row and the action buttons (px). */
export const ROW_GAP_PX = 4;
/** Air between the row and the lifted table (the own stool stands closest). */
export const ROW_AIR_PX = 8;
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

export function rowWidth(room: number, count: number): number {
  return Math.min(room, count * ROW_MAX_ITEM_PX);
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
