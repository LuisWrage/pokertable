/** The words on the stools of the upright table: a fixed share of the stool, until that share would fall below what can be read. */

/** Name and stack as a share of the stool's diameter. */
export const WORDS_SHARE = 0.212;
/** Smallest name and stack on a phone held upright (px, DESIGN.md chapter 10). */
const SMALLEST = 12;
/** Radius of the ivory face as a share of the stool's diameter, without the air to the rim. */
const FACE = 0.413;
/** How far the letters of the name reach from the middle of the disc (px): alone or as the middle one of three lines, right above the stack of a disc for three (it stands a little lower there), as one of two. */
const OF_THREE = 5.8;
const ABOVE_STACK = 8.8;
const OF_TWO = 11.6;

interface StoolWords {
  /** How many lines of the smallest type fit into the disc. Null: the disc is large enough for the fixed share. */
  lines: 1 | 2 | 3 | null;
  /** How much larger than its share the type stands on the stool. */
  lift: number;
  /** Width of the name (px on the screen): on its own or above the stack, below or above another line, between a word and the stack. */
  room: number;
  roomOfTwo: number;
  roomBetween: number;
}

/** @param d the stool as it is seen (px): its diameter times the scale of the table. */
export function stoolWords(d: number): StoolWords {
  const lift = Math.max(1, SMALLEST / (d * WORDS_SHARE));
  const lines = lift === 1 ? null : d >= 50 ? 3 : d >= 40 ? 2 : 1;
  const chord = (y: number) => 2 * Math.sqrt((d * FACE) ** 2 - y ** 2);
  return { lines, lift, room: chord(lines === 1 ? OF_THREE : lines === 2 ? OF_TWO : ABOVE_STACK), roomOfTwo: chord(OF_TWO), roomBetween: chord(OF_THREE) };
}
