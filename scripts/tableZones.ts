/**
 * The three logical zones of the poker table, measured from the painted table (public/assets/raster/table-topdown.webp,
 * 1920x924) and placed on the stage through the table frame of seat-layouts.json (centre 50% / 49.3%, width 74%).
 *
 *   Zone 1  stools: outside the table.
 *   Zone 2  outer felt ring: between the inner rail edge (blue aizome felt contour) and the white betting line.
 *           Hole cards, personal chip stacks and the dealer puck live here.
 *   Zone 3  betting area: inside the white betting line. Street bets live here, clear of board and pot.
 *
 * Both contours are concentric stadiums (a straight centre segment with round ends). All maths here runs in cqw
 * (1cqw = 1% of the stage width; stage height = 56.25cqw), so distances are isotropic. Anchors in seat-layouts.json
 * stay in stage % (x of the width, y of the height).
 *
 * Pure data + helpers without imports: used by the layout, scripts/compute-zone-anchors.ts and the geometry tests.
 */

export interface Pt {
  x: number;
  y: number;
}

export interface Stadium {
  /** Left / right end of the straight centre segment (cqw). */
  x0: number;
  x1: number;
  /** Centre line height (cqw). */
  cy: number;
  /** Radius (cqw). */
  r: number;
}

/** Axis-aligned box relative to an anchor (cqw at the 1440px reference stage). */
export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export const STAGE_H = 56.25;

/** Table frame (must match seat-layouts.json `tableFrame`). */
const FRAME = { centerX: 50, centerY: 49.3, widthPct: 74, imgW: 1920, imgH: 924 };
const PX = FRAME.widthPct / FRAME.imgW;
const IMG_X0 = FRAME.centerX - FRAME.widthPct / 2;
const IMG_Y0 = (FRAME.centerY * STAGE_H) / 100 - (FRAME.imgH * PX) / 2;

function imgStadium(x0: number, x1: number, cy: number, r: number): Stadium {
  return { x0: IMG_X0 + x0 * PX, x1: IMG_X0 + x1 * PX, cy: IMG_Y0 + cy * PX, r: r * PX };
}

/**
 * Inner rail edge = outer edge of the blue felt (inside the dark cushion lip), measured on the image:
 * blue felt y 128..799 at every column, round ends r 336px around x 463 / 1457.
 */
export const FELT: Stadium = imgStadium(463, 1457, 463.5, 336);

/** White betting line (centre of the 5px stroke): x 263.5..1656.5, y 265..658 in image px. */
export const BET_LINE_CENTER: Stadium = imgStadium(460, 1459.5, 461.5, 196.5);
const LINE_HALF = 2.5 * PX;
/** Inner / outer edge of the painted betting line. */
export const BET_LINE_INNER: Stadium = { ...BET_LINE_CENTER, r: BET_LINE_CENTER.r - LINE_HALF };
export const BET_LINE_OUTER: Stadium = { ...BET_LINE_CENTER, r: BET_LINE_CENTER.r + LINE_HALF };

/** Signed distance (cqw) from a point to the stadium contour: negative inside. */
export function stadiumDistance(s: Stadium, p: Pt): number {
  const cx = Math.min(s.x1, Math.max(s.x0, p.x));
  return Math.hypot(p.x - cx, p.y - s.cy) - s.r;
}

/** Stage % -> cqw. */
export function toCqw(p: Pt): Pt {
  return { x: p.x, y: (p.y * STAGE_H) / 100 };
}

/** cqw -> stage %. */
export function toPct(p: Pt): Pt {
  return { x: p.x, y: (p.y * 100) / STAGE_H };
}

/** Corners of a footprint box placed at `at` (cqw). */
function boxCorners(at: Pt, b: Box): Pt[] {
  return [
    { x: at.x + b.left, y: at.y + b.top },
    { x: at.x + b.right, y: at.y + b.top },
    { x: at.x + b.left, y: at.y + b.bottom },
    { x: at.x + b.right, y: at.y + b.bottom },
  ];
}

/**
 * Largest signed distance of a placed box to a stadium contour. For a convex stadium the farthest point of a box is
 * one of its corners, so `boxReach < -m` means the whole box lies inside with clearance m.
 */
export function boxReach(s: Stadium, at: Pt, b: Box): number {
  return Math.max(...boxCorners(at, b).map((c) => stadiumDistance(s, c)));
}

/**
 * Like boxReach, for a footprint with round corners of radius `rc` (a chip pile is round at its ends, its bounding
 * box corners are empty felt). Samples the corner arcs and edge midpoints.
 */
export function roundBoxReach(s: Stadium, at: Pt, b: Box, rc: number): number {
  const pts: Pt[] = [];
  const corners: Array<[number, number, number, number]> = [
    [b.left + rc, b.top + rc, -1, -1],
    [b.right - rc, b.top + rc, 1, -1],
    [b.left + rc, b.bottom - rc, -1, 1],
    [b.right - rc, b.bottom - rc, 1, 1],
  ];
  for (const [cx, cy, sx, sy] of corners) {
    for (let k = 0; k <= 6; k++) {
      const a = (k / 6) * (Math.PI / 2);
      pts.push({ x: at.x + cx + sx * rc * Math.cos(a), y: at.y + cy + sy * rc * Math.sin(a) });
    }
  }
  return Math.max(...pts.map((p) => stadiumDistance(s, p)));
}

/**
 * Smallest signed distance of a placed box to the contour (negative = some part reaches inside). Samples the box
 * edges, so `boxDepth > m` means the whole box stays outside the contour with clearance m.
 */
export function boxDepth(s: Stadium, at: Pt, b: Box, rc = 0): number {
  if (rc > 0) {
    // round corners: the corner arcs replace the box corners
    let m = Infinity;
    const corners: Array<[number, number, number, number]> = [
      [b.left + rc, b.top + rc, -1, -1],
      [b.right - rc, b.top + rc, 1, -1],
      [b.left + rc, b.bottom - rc, -1, 1],
      [b.right - rc, b.bottom - rc, 1, 1],
    ];
    for (const [cx, cy, sx, sy] of corners)
      for (let k = 0; k <= 6; k++) {
        const a = (k / 6) * (Math.PI / 2);
        m = Math.min(m, stadiumDistance(s, { x: at.x + cx + sx * rc * Math.cos(a), y: at.y + cy + sy * rc * Math.sin(a) }));
      }
    const inner = { left: b.left + rc, right: b.right - rc, top: b.top, bottom: b.bottom };
    const inner2 = { left: b.left, right: b.right, top: b.top + rc, bottom: b.bottom - rc };
    return Math.min(m, boxDepth(s, at, inner), boxDepth(s, at, inner2));
  }
  let min = Infinity;
  const steps = 8;
  for (let i = 0; i <= steps; i++) {
    const fx = at.x + b.left + ((b.right - b.left) * i) / steps;
    const fy = at.y + b.top + ((b.bottom - b.top) * i) / steps;
    for (const p of [
      { x: fx, y: at.y + b.top },
      { x: fx, y: at.y + b.bottom },
      { x: at.x + b.left, y: fy },
      { x: at.x + b.right, y: fy },
    ]) {
      min = Math.min(min, stadiumDistance(s, p));
    }
  }
  // The stadium's nearest point to the box may lie under the box: then the box overlaps the contour.
  const cx = Math.min(s.x1, Math.max(s.x0, at.x));
  const inside = cx >= at.x + b.left && cx <= at.x + b.right && s.cy >= at.y + b.top && s.cy <= at.y + b.bottom;
  return inside ? -Infinity : min;
}

/** Gap (cqw) between two placed boxes; negative = overlap depth. */
export function boxGap(a: Pt, ab: Box, b: Pt, bb: Box): number {
  const dx = Math.max(b.x + bb.left - (a.x + ab.right), a.x + ab.left - (b.x + bb.right));
  const dy = Math.max(b.y + bb.top - (a.y + ab.bottom), a.y + ab.top - (b.y + bb.bottom));
  if (dx < 0 && dy < 0) return Math.max(dx, dy);
  return Math.hypot(Math.max(0, dx), Math.max(0, dy));
}

/**
 * Visual footprints around their anchors, measured on the live DOM at the 1440px reference stage (cqw).
 * Stacks: up to 3 clay columns of 7 chips; bets: up to 2 columns plus the mono amount label below (or beside,
 * for `betCompact` slots: label right of the chips, at most 2 chips per column).
 */
export const FOOTPRINT = {
  oppStack: { left: -2.15, right: 2.15, top: -1.7, bottom: 1.2 },
  heroStack: { left: -3.15, right: 3.15, top: -2.45, bottom: 1.9 },
  bet: { left: -1.9, right: 1.9, top: -1.7, bottom: 2.25 },
  betCompact: { left: -1.6, right: 4.3, top: -1.05, bottom: 0.8 },
  oppCards: { left: -3.2, right: 3.2, top: -2.4, bottom: 2.4 },
  heroCards: { left: -7.2, right: 7.2, top: -5.05, bottom: 5.05 },
  dealer: { left: -1.05, right: 1.05, top: -1.05, bottom: 1.05 },
} satisfies Record<string, Box>;

/** Board: 5 card slots (5.45% wide, 0.9% gaps) centred at 50% / 46.8% (cqw box). */
export const BOARD_BOX: Box = { left: 34.5, right: 65.5, top: 22.5, bottom: 30.15 };

/** Pot zone: collected clay pile + "Pot" plate on the 50% axis (cqw box, room for a 6-digit pot). */
export const POT_BOX: Box = { left: 46.3, right: 53.7, top: 30.0, bottom: 35.35 };

/**
 * What really lies there on the smallest table (a phone on its side, 667px wide), where the type is largest against the
 * cloth: the chips and the digits of an amount like "640.000" or "1,25 Mio", below the chips or beside them (`betCompact`).
 */
export const BET_PARTS: Record<'below' | 'beside', Box[]> = {
  below: [{ left: -1.65, right: 1.65, top: -1.7, bottom: 0.8 }, { left: -3.4, right: 3.4, top: 1.25, bottom: 2.75 }],
  beside: [{ left: -1.65, right: 1.65, top: -1, bottom: 0.8 }, { left: 1.8, right: 8.5, top: -0.75, bottom: 0.75 }],
};
/** The same for the pot: its chips, and the number below them (.kyoto-pot-value in table.css). */
export const POT_PARTS: Box[] = [
  { left: 46.3, right: 53.7, top: 30.3, bottom: 32.65 },
  { left: 44.8, right: 55.2, top: 32.7, bottom: 35.1 },
];
/** The number with its word before it ("Pot 1.215") on the same table. */
export const POT_LINE: Box = { left: 42.8, right: 57.2, top: 32.7, bottom: 35.1 };
export const betParts = (s: { betCompact?: boolean }): Box[] => BET_PARTS[s.betCompact ? 'beside' : 'below'];
/** Smallest gap (cqw) between two things that are made of several boxes. */
export const partsGap = (a: Pt, ap: Box[], b: Pt, bp: Box[]): number => Math.min(...ap.flatMap((x) => bp.map((y) => boxGap(a, x, b, y))));

/** Corner radius of a chip pile footprint (half a chip). */
export const CHIP_CORNER = 0.8;

/** Safety margins of the spec (stage %, applied per axis: x in % of the width, y in % of the height). */
export const MARGIN = {
  /** Personal stacks / cards / dealer anchors keep this far inside the inner rail edge. */
  felt: 1.4,
  /** Bet anchors keep this far inside the white betting line. */
  betLine: 1.6,
} as const;

/** The anchor moved by ±m% along each stage axis stays inside the contour (min signed distance over the 4 probes). */
export function axisMarginReach(s: Stadium, anchorPct: Pt, mPct: number): number {
  const probes = [
    { x: anchorPct.x + mPct, y: anchorPct.y },
    { x: anchorPct.x - mPct, y: anchorPct.y },
    { x: anchorPct.x, y: anchorPct.y + mPct },
    { x: anchorPct.x, y: anchorPct.y - mPct },
  ];
  return Math.max(...probes.map((p) => stadiumDistance(s, toCqw(p))));
}
