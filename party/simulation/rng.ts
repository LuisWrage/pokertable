/**
 * Seeded, serialisable PRNG (mulberry32). The whole state is one uint32, so a scheduler or simulation can
 * persist it next to its other state and resume bit-for-bit. Not for cryptographic use.
 */
export interface RngState { s: number }

export function rngState(seed: number): RngState {
  // Spread small integer seeds so seed 1 and seed 2 do not start on neighbouring states.
  let h = (seed >>> 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return { s: (h ^ (h >>> 16)) >>> 0 };
}

/** Uniform float in [0, 1). Mutates `state`. */
export function nextFloat(state: RngState): number {
  let t = (state.s = (state.s + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Integer in [lo, hi] inclusive. */
export function nextInt(state: RngState, lo: number, hi: number): number {
  return lo + Math.min(hi - lo, Math.floor(nextFloat(state) * (hi - lo + 1)));
}

/** Standard normal via Box-Muller (consumes two draws). */
export function nextGaussian(state: RngState): number {
  const u = 1 - nextFloat(state);
  const v = nextFloat(state);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Closure view for code that expects `() => number`. Shares (and advances) the given state. */
export function rngFn(state: RngState): () => number {
  return () => nextFloat(state);
}
