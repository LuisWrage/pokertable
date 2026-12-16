import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  STICKER_CLOSE_MS,
  STICKER_COUNT,
  STICKER_HIT_PX,
  STICKER_REOPEN_LOCK_MS,
  StickerHoverIntent,
  computeStickerLayout,
  safeZonePath,
  type StickerLayoutInput,
} from '../src/utils/stickerMenu';

/** Hero seat circles as measured in the live app (centre, radius incl. the 1.085 open lift). */
const CASES: Array<{ name: string; input: StickerLayoutInput; mode: 'ring' | 'crown' }> = [
  { name: '1440x900', input: { cx: 720, cy: 745.6, seatR: 57.8, viewportW: 1440, viewportH: 900 }, mode: 'ring' },
  { name: '1280x720', input: { cx: 640, cy: 622.8, seatR: 51.4, viewportW: 1280, viewportH: 720 }, mode: 'crown' },
  // Hero right on the bottom edge (small laptop window): crown, clamped above the edge.
  { name: '1280x640 edge', input: { cx: 640, cy: 600, seatR: 48, viewportW: 1280, viewportH: 640 }, mode: 'crown' },
];

describe('sticker menu geometry', () => {
  for (const c of CASES) {
    it(`${c.name}: 8 stickers outside the seat circle and inside the viewport (${c.mode})`, () => {
      const l = computeStickerLayout(c.input);
      expect(l.mode).toBe(c.mode);
      expect(l.points).toHaveLength(STICKER_COUNT);
      const half = STICKER_HIT_PX / 2;
      for (const p of l.points) {
        const d = Math.hypot(p.x - c.input.cx, p.y - c.input.cy);
        expect(d - half - c.input.seatR).toBeGreaterThan(0);
        expect(p.x - half).toBeGreaterThanOrEqual(10);
        expect(p.x + half).toBeLessThanOrEqual(c.input.viewportW - 10);
        expect(p.y - half).toBeGreaterThanOrEqual(10);
        expect(p.y + half).toBeLessThanOrEqual(c.input.viewportH - 10);
      }
      // Neighbouring hit targets never overlap.
      for (let i = 1; i < l.points.length; i++) {
        const a = l.points[i - 1];
        const b = l.points[i];
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(STICKER_HIT_PX);
      }
    });
  }

  it('crown spans symmetric from about 8 to 4 o clock over 12', () => {
    const l = computeStickerLayout(CASES[1].input);
    const first = l.points[0].deg;
    const last = l.points[STICKER_COUNT - 1].deg;
    expect(last - first).toBeGreaterThanOrEqual(180);
    expect(last - first).toBeLessThanOrEqual(235);
    expect((first + last) / 2).toBeCloseTo(-90, 5);
  });

  it('stays above an action dock below the seat', () => {
    const input = { ...CASES[0].input, obstacles: [{ left: 600, top: 800, right: 900, bottom: 890 }] };
    const l = computeStickerLayout(input);
    expect(l.mode).toBe('crown');
    for (const p of l.points) expect(p.y + STICKER_HIT_PX / 2).toBeLessThanOrEqual(796);
  });

  it('ignores a dock that does not overlap the seat horizontally', () => {
    const input = { ...CASES[0].input, obstacles: [{ left: 1100, top: 800, right: 1430, bottom: 890 }] };
    expect(computeStickerLayout(input).mode).toBe('ring');
  });

  it('safe zone path runs through every sticker and closes only for the full ring', () => {
    const ring = computeStickerLayout(CASES[0].input);
    const crown = computeStickerLayout(CASES[1].input);
    expect(safeZonePath(ring, 0, 0).endsWith('Z')).toBe(true);
    expect(safeZonePath(crown, 0, 0).endsWith('Z')).toBe(false);
    expect(safeZonePath(crown, 0, 0).split(/[ML]/).filter((s) => s.trim()).length).toBe(STICKER_COUNT);
  });
});

describe('sticker menu hover tolerance', () => {
  let open = false;
  let now = 0;
  const setOpen = vi.fn((o: boolean) => {
    open = o;
  });
  const make = () => new StickerHoverIntent({ isOpen: () => open, setOpen, now: () => now });

  beforeEach(() => {
    vi.useFakeTimers();
    open = false;
    now = 0;
    setOpen.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it('mouseleave keeps the menu open for 300ms, then closes', () => {
    const h = make();
    h.toggle();
    expect(open).toBe(true);
    h.leave();
    vi.advanceTimersByTime(STICKER_CLOSE_MS - 1);
    expect(open).toBe(true);
    vi.advanceTimersByTime(1);
    expect(open).toBe(false);
  });

  it('re-entering within the grace period cancels the close', () => {
    const h = make();
    h.toggle();
    h.leave();
    vi.advanceTimersByTime(250);
    h.enter();
    vi.advanceTimersByTime(1000);
    expect(open).toBe(true);
    expect(h.closing).toBe(false);
  });

  it('a sticker click closes at once and blocks re-opening for 250ms', () => {
    const h = make();
    h.toggle();
    h.leave();
    h.pick();
    expect(open).toBe(false);
    expect(h.closing).toBe(false);
    now += STICKER_REOPEN_LOCK_MS - 1;
    h.toggle();
    expect(open).toBe(false);
    now += 1;
    h.toggle();
    expect(open).toBe(true);
  });

  it('hover never opens and leave while closed does nothing', () => {
    const h = make();
    h.enter();
    h.leave();
    vi.advanceTimersByTime(1000);
    expect(open).toBe(false);
    expect(setOpen).not.toHaveBeenCalled();
  });
});
