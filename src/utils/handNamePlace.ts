import type { MBox } from '../config/mobileSeatAnchors';

/** A box around a centre point. */
export const boxAt = (x: number, y: number, w: number, h: number): MBox => ({ left: x - w / 2, right: x + w / 2, top: y - h / 2, bottom: y + h / 2 });

interface Room {
  /** Size of the plate with the name. */
  w: number;
  h: number;
  /** Lower edge of the plate: just above the raised board cards. */
  bottom: number;
  /** What it stands above, best first: [left, right] of a row of cards that won. */
  over: Array<readonly [number, number]>;
  /** Board cards of no meaning for this hand: a name above them would name the wrong cards. */
  beside: Array<readonly [number, number]>;
  /** The cloth at that height: only when there is no room above the cards. */
  cloth: { from: number; to: number };
  /** Shown hands, stools: the name never lies on them. */
  cards: MBox[];
  /** Chips and the puck: only when there is no other way. */
  chips: MBox[];
}

const STEP = 0.25;
const ON_CARDS = 1000;
const ON_CHIPS = 15;
/** For every cqw of its width above a card that did not win. */
const ON_BESIDE = 4;
/** Cloth between the plate and a shown hand beside it: its cards lie tilted and reach a little out of their box (cqw). */
const AIR = 0.6;

const depth = (a: MBox, b: MBox): number =>
  Math.max(0, Math.min(Math.min(a.right, b.right) - Math.max(a.left, b.left), Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)));

export interface NamePlace {
  /** The middle of the plate (cqw). */
  x: number;
  y: number;
  /** It lies on no card. */
  clear: boolean;
  /** It stands above cards that won, and above no other one. */
  above: boolean;
}

/** The rows of neighbouring cards in `won` (places on the board), the longest first. */
export function rowsOf(won: number[]): Array<[number, number]> {
  const rows: Array<[number, number]> = [];
  for (const i of won) {
    const last = rows.at(-1);
    if (last && last[1] === i - 1) last[1] = i;
    else rows.push([i, i]);
  }
  return rows.sort((a, b) => b[1] - b[0] - (a[1] - a[0]));
}

/**
 * Where the name of the winning hand stands (all lengths in cqw): right above the cards that won, in the middle of them
 * and, if a hand lies there, further left or right within their width. Too wide for one row it tries the next, and only
 * then the nearest gap on the cloth, rather off the board than above a card that did not win.
 */
export function placeHandName({ w, h, bottom, over, beside, cloth, cards, chips }: Room): NamePlace {
  const y = bottom - h / 2;
  const cost = (x: number, wish: number) => {
    const plate = boxAt(x, y, w, h);
    const aired = boxAt(x, y, w + 2 * AIR, h);
    return Math.abs(x - wish) +
      cards.reduce((sum, b) => sum + (depth(aired, b) > 0 ? ON_CARDS * (1 + depth(aired, b)) : 0), 0) +
      chips.reduce((sum, b) => sum + (depth(plate, b) > 0 ? ON_CHIPS : 0), 0) +
      beside.reduce((sum, [l, r]) => sum + ON_BESIDE * Math.max(0, Math.min(r, plate.right) - Math.max(l, plate.left)), 0);
  };
  const best = (from: number, to: number, wish: number) => {
    let found = { x: wish, cost: cost(wish, wish) };
    for (let x = from; x <= to + 1e-6; x += STEP) if (cost(x, wish) < found.cost) found = { x, cost: cost(x, wish) };
    return found;
  };
  for (const [left, right] of over) {
    // A plate wider than its cards may still move as long as it covers all of them.
    const [a, b] = [left + w / 2, right - w / 2];
    const at = best(Math.min(a, b), Math.max(a, b), (left + right) / 2);
    if (at.cost < ON_CARDS) return { x: at.x, y, clear: true, above: true };
  }
  const wish = Math.min(cloth.to - w / 2, Math.max(cloth.from + w / 2, over.length ? (over[0][0] + over[0][1]) / 2 : (cloth.from + cloth.to) / 2));
  const at = best(cloth.from + w / 2, cloth.to - w / 2, wish);
  return { x: at.x, y, clear: at.cost < ON_CARDS, above: false };
}
