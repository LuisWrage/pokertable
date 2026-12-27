import { describe, expect, it } from 'vitest';
import { FLIGHT_LOST_MS, LANDED_FADE_MS, LANDED_HOLD_MS, ROW_MAX_ITEM_PX, isFlying, rowWidth, stickerAt, swellAt, type RowBox } from '../src/utils/stickerRow';
import { STICKER_COUNT, STICKER_ROW_PX, computeStickerRow } from '../src/utils/stickerMenu';
import { placeOf } from '../src/utils/ranking';

const box: RowBox = { left: 10, top: 700, width: 360, height: 52 };

describe('phone sticker row', () => {
  it('gives eight 44px targets on a 360px phone and never grows past the cap', () => {
    expect(rowWidth(356, 8) / 8).toBeGreaterThanOrEqual(44);
    expect(rowWidth(800, 8)).toBe(8 * ROW_MAX_ITEM_PX);
  });

  it('holds the sticker under the finger, also a thumb above the row, and nothing off the row', () => {
    expect(stickerAt(box, 8, 10 + 45 * 3 + 20, 726)).toBe(3);
    expect(stickerAt(box, 8, 10 + 45 * 3 + 20, 650)).toBe(3);
    expect(stickerAt(box, 8, 10 + 45 * 3 + 20, 500)).toBeNull();
    expect(stickerAt(box, 8, 10 + 45 * 3 + 20, 790)).toBeNull();
    expect(stickerAt(box, 8, 4, 726)).toBeNull();
    expect(stickerAt(box, 8, 371, 726)).toBeNull();
  });

  it('swells highest under the finger and leaves far stickers alone', () => {
    const x = 10 + 45 * 3.5;
    const s = Array.from({ length: 8 }, (_, i) => swellAt(box, 8, i, x));
    expect(Math.max(...s)).toBe(s[3]);
    expect(s[2]).toBeCloseTo(s[4]);
    expect(s[2]).toBeGreaterThan(1);
    expect(s[0]).toBe(1);
    expect(s[7]).toBe(1);
  });
});

describe('sent sticker', () => {
  const sent = { id: 'clap', at: 1000 };
  it('is taken over at the table while the flown one is still to be seen', () => {
    expect(isFlying(sent, 'clap', 1040)).toBe(true);
    expect(isFlying({ ...sent, landedAt: 1400 }, 'clap', 1450)).toBe(true);
  });
  it('pops in as usual when nothing is flying', () => {
    expect(isFlying(null, 'clap', 1040)).toBe(false);
    expect(isFlying(sent, 'fire', 1040)).toBe(false);
    expect(isFlying(sent, 'clap', 1000 + FLIGHT_LOST_MS)).toBe(false);
    expect(isFlying({ ...sent, landedAt: 1400 }, 'clap', 1400 + LANDED_HOLD_MS + LANDED_FADE_MS)).toBe(false);
  });
});

describe('sticker row through the own stool (phone on its side)', () => {
  const input = { cx: 340, cy: 358, seatR: 29, viewportW: 844, viewportH: 390 };

  it('lays four targets on each side of the stool, none on it or on each other', () => {
    const l = computeStickerRow(input)!;
    expect(l.mode).toBe('row');
    expect(l.points).toHaveLength(STICKER_COUNT);
    const xs = l.points.map((p) => p.x);
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(STICKER_ROW_PX);
    expect(Math.min(...xs.map((x) => Math.abs(x - input.cx)))).toBeGreaterThanOrEqual(input.seatR + STICKER_ROW_PX / 2);
    for (const p of l.points) expect(p.y + STICKER_ROW_PX / 2).toBeLessThanOrEqual(input.viewportH);
  });

  it('runs a little lower where the own cards reach down beside the stool, as in the window of Safari', () => {
    const l = computeStickerRow({ cx: 285, cy: 303, seatR: 31.5, viewportW: 734, viewportH: 343, obstacles: [{ left: 202, right: 281, top: 227, bottom: 282 }, { left: 56, right: 114, top: 223, bottom: 281 }, { left: 570, right: 726, top: 64, bottom: 335 }] })!;
    expect(l.mode).toBe('row');
    for (const p of l.points) {
      expect(p.y - STICKER_ROW_PX / 2).toBeGreaterThanOrEqual(282);
      expect(p.y + STICKER_ROW_PX / 2).toBeLessThanOrEqual(343);
    }
  });

  it('gives way where a stool or the screen edge is in the way', () => {
    expect(computeStickerRow({ ...input, obstacles: [{ left: 130, right: 186, top: 296, bottom: 350 }] })).toBeNull();
    expect(computeStickerRow({ ...input, cx: 150 })).toBeNull();
  });
});

describe('ranking places', () => {
  it('equal stacks share a place', () => {
    const rows = [{ stack: 1000 }, { stack: 1000 }, { stack: 990 }, { stack: 0 }, { stack: 0 }];
    expect(rows.map((_, i) => placeOf(rows, i))).toEqual([1, 1, 3, 4, 4]);
  });
});
