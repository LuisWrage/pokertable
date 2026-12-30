/**
 * Where a small window stands: beside the thing that was tapped, whole on the screen, and off everything a player needs
 * while it is open (own cards, action buttons). Pure numbers in CSS pixels.
 */
export interface Box { left: number; top: number; width: number; height: number }

export interface Zone extends Box {
  /** How much it hurts to lie over it. */
  weight: number;
}

/** Room at each edge of the screen that stays free: notch, round corners, home bar. */
export interface Edges { top: number; right: number; bottom: number; left: number }

const NO_EDGES: Edges = { top: 0, right: 0, bottom: 0, left: 0 };
const GAP = 12;
/** From the window to the edge of the screen, and to a bar or something else that stays free. */
const MARGIN = 16;
const AIR = 10;
/** What was tapped stays in sight: the price of hiding all of it. */
const HIDES_ANCHOR = 30_000;
/** A window that has to move away still stands as near to what was tapped as it can. */
const NEARNESS = 12;

const overlap = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top));

/** `under`: lower edge of a bar. The window stays below it wherever it is whole on the screen there. */
export function placeWindow(anchor: Box, size: { width: number; height: number }, view: { width: number; height: number }, zones: readonly Zone[], edges: Edges = NO_EDGES, under = 0): { left: number; top: number } {
  const { width, height } = size;
  const ceiling = under + AIR + height <= view.height - Math.max(MARGIN, edges.bottom) ? Math.max(edges.top, under + AIR) : edges.top;
  const inside = (at: number, length: number, room: number, before: number, after: number) => Math.round(Math.max(MARGIN, before, Math.min(at, room - length - Math.max(MARGIN, after))));
  const middle = { left: anchor.left + anchor.width / 2 - width / 2, top: anchor.top + anchor.height / 2 - height / 2 };
  // Beside, below or above what was tapped, or up against the edge of something that has to stay free.
  const lefts = [anchor.left + anchor.width + GAP, anchor.left - GAP - width, middle.left, (view.width - width) / 2, ...zones.flatMap((z) => [z.left + z.width + AIR, z.left - width - AIR])];
  const tops = [middle.top, anchor.top + anchor.height + GAP, anchor.top - GAP - height, ...zones.flatMap((z) => [z.top + z.height + AIR, z.top - height - AIR])];
  const cost = (box: Box) =>
    (HIDES_ANCHOR * overlap(box, anchor)) / Math.max(1, anchor.width * anchor.height) +
    zones.reduce((sum, z) => sum + overlap(box, z) * z.weight, 0) +
    NEARNESS * Math.hypot(box.left - middle.left, box.top - middle.top);
  const spots = lefts.flatMap((l) => tops.map((t) => ({ left: inside(l, width, view.width, edges.left, edges.right), top: inside(t, height, view.height, ceiling, edges.bottom), width, height })));
  const { left, top } = spots.reduce((best, spot) => (cost(spot) < cost(best) ? spot : best));
  return { left, top };
}
