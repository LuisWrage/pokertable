/**
 * Random numbers that can be repeated: the same start always gives the same row (mulberry32). Not for anything secret;
 * the deck is shuffled with `crypto` (shared/engine/pokerEngine.ts).
 */

/** Hash of a text (FNV-1a). */
export function textHash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** The whole state is one number, so whoever has to can store it and go on from there. */
export interface RngState { s: number }

/** The next number in [0, 1). Moves `state` on. */
export function nextFloat(state: RngState): number {
  let t = (state.s = (state.s + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Numbers in [0, 1), the same row for the same number. */
export function randomFrom(seed: number): () => number {
  const state: RngState = { s: seed >>> 0 };
  return () => nextFloat(state);
}

/** The same for a text: whoever draws from a name always gets that name's numbers. */
export const seededRandom = (text: string): (() => number) => randomFrom(textHash(text));

/** Standard normal from two draws. */
export const normalOf = (r: () => number): number => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
