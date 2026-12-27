/**
 * Desktop radial sticker menu around the hero's own seat circle: pure geometry + hover intent, no DOM.
 *
 * Geometry: 8 stickers sit on a ring OUTSIDE the seat circle (radius = seatR + size / 2 + gap). When the full ring
 * would reach below the bottom limit (viewport edge - 10px, or the top of the action dock), the 8 stickers spread
 * as a wide upper / side crown from about 8 o'clock over 12 to about 4 o'clock instead. Every centre is finally
 * clamped into the viewport with >= 10px padding.
 *
 * Hover intent: leaving the seat / menu only starts a 300ms close timer; any re-entry cancels it. A pick closes at
 * once and blocks re-opening for 250ms.
 */

export const STICKER_COUNT = 8;
/** Hit target of one sticker (px). */
export const STICKER_HIT_PX = 46;
/** Clear gap between the seat circle's edge and a sticker's hit target (px). */
export const STICKER_RING_GAP_PX = 12;
/** Minimum distance of every sticker from the viewport edges (px). */
const STICKER_VIEWPORT_PAD_PX = 10;
/** Invisible safe zone around the stickers (px beyond each hit target). */
export const STICKER_SAFE_BUFFER_PX = 22;
/** Close delay after the pointer left the seat circle and the menu. */
export const STICKER_CLOSE_MS = 300;
/** After a pick the menu cannot reopen for this long (pointer still resting on the seat). */
export const STICKER_REOPEN_LOCK_MS = 250;

/** Widest crown (deg) when the ring cannot close below the seat: about 8 o'clock to 4 o'clock. */
const CROWN_MAX_SPAN_DEG = 230;
/** Narrowest crown before the radius grows instead. */
const CROWN_MIN_SPAN_DEG = 180;

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface StickerLayoutInput {
  /** Seat circle centre in viewport px. */
  cx: number;
  cy: number;
  /** Seat circle radius (px). */
  seatR: number;
  viewportW: number;
  viewportH: number;
  /** Elements the menu must stay above (the action dock): only rects below the seat and overlapping it in x count. */
  obstacles?: readonly Rect[];
  size?: number;
  gap?: number;
  pad?: number;
}

interface StickerPoint {
  x: number;
  y: number;
  /** Screen angle (deg, 0 = 3 o'clock, -90 = 12 o'clock, clockwise positive). */
  deg: number;
}

export interface StickerLayout {
  mode: 'ring' | 'crown' | 'row';
  radius: number;
  size: number;
  points: StickerPoint[];
  /** Lowest allowed sticker centre (viewport px). */
  maxY: number;
}

const rad = (d: number) => (d * Math.PI) / 180;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Lowest allowed bottom edge for a sticker: viewport - pad, and above any obstacle (dock) below the seat. */
function stickerBottomLimit(input: StickerLayoutInput, reach: number): number {
  const pad = input.pad ?? STICKER_VIEWPORT_PAD_PX;
  let limit = input.viewportH - pad;
  for (const r of input.obstacles ?? []) {
    const overlapsX = r.right > input.cx - reach && r.left < input.cx + reach;
    if (overlapsX && r.top > input.cy && r.top - 4 < limit) limit = r.top - 4;
  }
  return limit;
}

/** Ring radius that keeps every sticker outside the seat circle and neighbours from touching at the given step. */
function ringRadius(seatR: number, size: number, gap: number, stepDeg: number): number {
  const outside = seatR + size / 2 + gap;
  const noTouch = (size + 4) / (2 * Math.sin(rad(stepDeg) / 2));
  return Math.max(outside, noTouch);
}

function crownAngles(spanDeg: number): number[] {
  const step = spanDeg / (STICKER_COUNT - 1);
  const start = -90 - spanDeg / 2;
  return Array.from({ length: STICKER_COUNT }, (_, i) => start + i * step);
}

export function computeStickerLayout(input: StickerLayoutInput): StickerLayout {
  const size = input.size ?? STICKER_HIT_PX;
  const gap = input.gap ?? STICKER_RING_GAP_PX;
  const pad = input.pad ?? STICKER_VIEWPORT_PAD_PX;
  const { cx, cy, seatR, viewportW } = input;

  // 1. Full ring, every 45deg, starting at -67.5deg so no sticker sits right on 6 o'clock.
  const ringR = ringRadius(seatR, size, gap, 360 / STICKER_COUNT);
  const maxBottom = stickerBottomLimit(input, ringR + size);
  const maxY = maxBottom - size / 2;
  let mode: StickerLayout['mode'] = 'ring';
  let radius = ringR;
  let angles = Array.from({ length: STICKER_COUNT }, (_, i) => -67.5 + i * 45);
  const lowest = (r: number, a: number[]) => cy + r * Math.max(...a.map((d) => Math.sin(rad(d))));

  if (lowest(ringR, angles) > maxY) {
    // 2. Crown above / beside the seat: widest span that still fits, never narrower than CROWN_MIN_SPAN_DEG.
    mode = 'crown';
    let span = CROWN_MAX_SPAN_DEG;
    for (; span > CROWN_MIN_SPAN_DEG; span -= 5) {
      const r = ringRadius(seatR, size, gap, span / (STICKER_COUNT - 1));
      if (lowest(r, crownAngles(span)) <= maxY) break;
    }
    angles = crownAngles(span);
    radius = ringRadius(seatR, size, gap, span / (STICKER_COUNT - 1));
  }

  // 3. Defensive viewport clamp (>= pad from every edge, never below the dock).
  const half = size / 2;
  const points = angles.map((deg) => ({
    deg,
    x: clamp(cx + radius * Math.cos(rad(deg)), pad + half, viewportW - pad - half),
    y: clamp(cy + radius * Math.sin(rad(deg)), pad + half, Math.max(pad + half, maxY)),
  }));
  return { mode, radius, size, points, maxY };
}

/** One target in the row through the own stool (phone on its side). */
export const STICKER_ROW_PX = 44;

/**
 * Phone on its side: the eight stickers lie in one line with the own stool, four on each side, on the dark floor
 * below the table. The own cards stay free (the crown would lie on them): where cards or a neighbour's stool reach down
 * into the line, it runs through the lower half of the stool. Null where that is not enough (8 and 9 seats, the action
 * column, the screen edge): the crown stays the fallback there.
 */
export function computeStickerRow(input: StickerLayoutInput): StickerLayout | null {
  const size = STICKER_ROW_PX;
  const gap = 5;
  const half = STICKER_COUNT / 2;
  const first = input.seatR + gap + size / 2;
  const reach = first + (half - 0.5) * size;
  if (input.cx - reach < 4 || input.cx + reach > input.viewportW - 4) return null;
  const above = (input.obstacles ?? []).filter((r) => r.right > input.cx - reach && r.left < input.cx + reach);
  const lowest = input.viewportH - size / 2 - 2;
  const y = Math.max(Math.min(input.cy, lowest), ...above.map((r) => r.bottom + size / 2));
  if (y > lowest || y - input.cy > input.seatR / 2) return null;
  const points = Array.from({ length: STICKER_COUNT }, (_, i) => {
    const left = i < half;
    const k = left ? half - 1 - i : i - half;
    return { x: input.cx + (left ? -1 : 1) * (first + k * size), y, deg: left ? 180 : 0 };
  });
  return { mode: 'row', radius: first, size, points, maxY: y };
}

/** Polyline through the sticker centres for the invisible safe zone (closed for the full ring). */
export function safeZonePath(layout: StickerLayout, originX: number, originY: number): string {
  const pts = layout.points.map((p) => `${(p.x - originX).toFixed(1)} ${(p.y - originY).toFixed(1)}`);
  return `M ${pts.join(' L ')}${layout.mode === 'ring' ? ' Z' : ''}`;
}

// ------------------------------------------------------------------------------------------------ hover intent

export interface StickerHoverOptions {
  setOpen: (open: boolean) => void;
  isOpen: () => boolean;
  closeMs?: number;
  reopenLockMs?: number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

/**
 * Close-intent controller shared by the seat circle, the safe zone and every sticker. Hover never opens; a click on
 * the seat toggles; leaving starts the grace timer; entering anything of the menu cancels it.
 */
export class StickerHoverIntent {
  private timer: unknown = null;
  private lockedUntil = 0;
  private readonly o: Required<StickerHoverOptions>;

  constructor(opts: StickerHoverOptions) {
    this.o = {
      closeMs: STICKER_CLOSE_MS,
      reopenLockMs: STICKER_REOPEN_LOCK_MS,
      now: () => Date.now(),
      setTimer: (fn, ms) => globalThis.setTimeout(fn, ms),
      clearTimer: (h) => globalThis.clearTimeout(h as ReturnType<typeof setTimeout>),
      ...opts,
    };
  }

  get closing(): boolean {
    return this.timer !== null;
  }

  cancel(): void {
    if (this.timer !== null) this.o.clearTimer(this.timer);
    this.timer = null;
  }

  /** Pointer entered the seat circle, the safe zone or a sticker. */
  enter(): void {
    this.cancel();
  }

  /** Pointer left one of them: close after the grace period unless something of the menu is entered again. */
  leave(): void {
    if (!this.o.isOpen()) return;
    this.cancel();
    this.timer = this.o.setTimer(() => {
      this.timer = null;
      this.o.setOpen(false);
    }, this.o.closeMs);
  }

  /** Click / Enter on the seat circle. */
  toggle(): void {
    this.cancel();
    if (this.o.isOpen()) this.o.setOpen(false);
    else if (this.o.now() >= this.lockedUntil) this.o.setOpen(true);
  }

  /** A sticker was clicked: close at once and block re-opening for a moment. */
  pick(): void {
    this.cancel();
    this.lockedUntil = this.o.now() + this.o.reopenLockMs;
    this.o.setOpen(false);
  }

  /** Click-away / Escape. */
  close(): void {
    this.cancel();
    if (this.o.isOpen()) this.o.setOpen(false);
  }

  dispose(): void {
    this.cancel();
  }
}
