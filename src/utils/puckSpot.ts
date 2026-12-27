import type { MBox } from '../config/mobileSeatAnchors';

interface Pt { x: number; y: number }

/** Overlap of a round puck with a box, 0 when they stand apart. */
const covered = (at: Pt, d: number, b: MBox): number =>
  Math.max(0, d / 2 - Math.hypot(Math.max(b.left - at.x, 0, at.x - b.right), Math.max(b.top - at.y, 0, at.y - b.bottom)));

const STEP = 0.5;
const FARTHEST = 14;
const DIRECTIONS = 24;

/**
 * Where the dealer puck lies: at its place beside the dealer's cards, and when something has landed on that, at the
 * nearest spot of free cloth. All lengths in cqw; `onCloth` says whether the whole puck fits on the blue there.
 */
export function puckSpot(home: Pt, d: number, taken: MBox[], onCloth: (at: Pt) => boolean): Pt {
  const free = (at: Pt) => taken.every((b) => covered(at, d, b) === 0);
  if (free(home)) return home;
  for (let r = STEP; r <= FARTHEST; r += STEP) {
    for (let i = 0; i < DIRECTIONS; i++) {
      const a = (i / DIRECTIONS) * 2 * Math.PI;
      const at = { x: home.x + r * Math.cos(a), y: home.y + r * Math.sin(a) };
      if (free(at) && onCloth(at)) return at;
    }
  }
  return home;
}
