import { describe, expect, it } from 'vitest';
import { placeWindow, type Box, type Zone } from '../src/social/placeWindow';

const PHONE = { width: 393, height: 702 };
const DESK = { width: 1440, height: 900 };
const SIZE = { width: 284, height: 383 };
const at = (left: number, top: number, width: number, height = width): Box => ({ left, top, width, height });
const covers = (a: Box, b: Box) => a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
const place = (anchor: Box, view: { width: number; height: number }, zones: Zone[] = [], size = SIZE) => ({ ...placeWindow(anchor, size, view, zones), ...size });

describe('the window of a player', () => {
  it('stands right beside what was tapped, level with it', () => {
    const stool = at(145, 230, 100);
    expect(place(stool, DESK)).toMatchObject({ left: 257, top: 89 });
  });

  it('goes to the other side at the right edge', () => {
    const stool = at(1200, 400, 100);
    expect(place(stool, DESK).left).toBe(1200 - 12 - SIZE.width);
  });

  it('is always whole on the screen and hides what was tapped only where nothing else fits', () => {
    for (const [left, top] of [[0, 0], [700, 0], [1340, 0], [0, 800], [1340, 800], [670, 760]] as const) {
      const box = place(at(left, top, 100), DESK);
      expect(box.left).toBeGreaterThanOrEqual(16);
      expect(box.top).toBeGreaterThanOrEqual(16);
      expect(box.left + box.width).toBeLessThanOrEqual(DESK.width - 16);
      expect(box.top + box.height).toBeLessThanOrEqual(DESK.height - 16);
      expect(covers(box, at(left, top, 100))).toBe(false);
    }
  });

  it('ends above the home bar and beside the notch', () => {
    const edges = { top: 62, right: 0, bottom: 34, left: 62 };
    for (const stool of [at(0, 640, 60), at(320, 640, 60), at(0, 0, 60)]) {
      const spot = placeWindow(stool, SIZE, PHONE, [], edges);
      expect(spot.top).toBeGreaterThanOrEqual(edges.top);
      expect(spot.top + SIZE.height).toBeLessThanOrEqual(PHONE.height - edges.bottom);
      expect(spot.left).toBeGreaterThanOrEqual(edges.left);
    }
  });

  it('stays below the rail of views wherever it fits there, and else covers it rather than run over the edge', () => {
    const row = at(16, 535, 360, 30);
    expect(placeWindow(row, SIZE, { width: 393, height: 852 }, [], undefined, 149).top).toBe(159);
    const flat = placeWindow(at(60, 200, 80, 30), { width: 452, height: 360 }, { width: 852, height: 393 }, [], undefined, 45);
    expect(flat.top).toBeGreaterThanOrEqual(16);
    expect(flat.top + 360).toBeLessThanOrEqual(393 - 16);
  });

  it('leaves the own cards, the buttons and the top line of a phone free, wherever the stool is', () => {
    const cards: Zone = { ...at(125, 450, 145, 105), weight: 6 };
    const dock: Zone = { ...at(0, 632, 393, 70), weight: 8 };
    const line: Zone = { ...at(0, 0, 393, 44), weight: 1.5 };
    for (const stool of [at(10, 165, 62), at(165, 70, 62), at(320, 165, 62), at(10, 355, 62), at(320, 355, 62)]) {
      const box = place(stool, PHONE, [cards, dock, line]);
      for (const zone of [cards, dock, line]) expect(covers(box, zone)).toBe(false);
    }
  });
});
