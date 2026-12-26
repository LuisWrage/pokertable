import type { MBox } from '../config/mobileSeatAnchors';

/** A box around a centre point. */
export const boxAt = (x: number, y: number, w: number, h: number): MBox => ({ left: x - w / 2, right: x + w / 2, top: y - h / 2, bottom: y + h / 2 });

interface Room {
  /** Size of the plate with the name. */
  w: number;
  h: number;
  /** Lower edge of the plate: just above the raised board cards. */
  bottom: number;
  /** Where its middle would like to be: over the framed board cards. */
  over: number;
  /** The cloth at that height. */
  from: number;
  to: number;
  /** Shown hands, stools: the name never lies on them. */
  cards: MBox[];
  /** Chips and the puck: only when there is no other way. */
  chips: MBox[];
}

const STEP = 0.5;
const ON_CARDS = 1000;
const ON_CHIPS = 15;

const depth = (a: MBox, b: MBox): number =>
  Math.max(0, Math.min(Math.min(a.right, b.right) - Math.max(a.left, b.left), Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)));

/**
 * Where the name of the winning hand stands (its middle, all lengths in cqw): on one line right above the board, as
 * close to the framed cards as the hands lying there allow. `clear` is false when it is too wide for every gap.
 */
export function placeHandName({ w, h, bottom, over, from, to, cards, chips }: Room): { x: number; y: number; clear: boolean } {
  const y = bottom - h / 2;
  const [first, last] = [from + w / 2, to - w / 2];
  let best = Math.min(last, Math.max(first, over));
  let least = Infinity;
  for (let i = 0; i <= (to - from) / STEP; i++) {
    // from the wished place outwards, left and right in turn
    const x = over + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * STEP * 2;
    if (x < first || x > last) continue;
    const plate = boxAt(x, y, w, h);
    const cost =
      Math.abs(x - over) +
      cards.reduce((sum, b) => sum + (depth(plate, b) > 0 ? ON_CARDS * (1 + depth(plate, b)) : 0), 0) +
      chips.reduce((sum, b) => sum + (depth(plate, b) > 0 ? ON_CHIPS : 0), 0);
    if (cost < least) [best, least] = [x, cost];
  }
  return { x: best, y, clear: least < ON_CARDS };
}
