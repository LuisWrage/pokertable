export const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
export const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
/** Soft start and end. */
export const smooth = (x: number): number => clamp01(x) ** 2 * (3 - 2 * clamp01(x));
/** Quick start and a long calm end, like --ease-glide. */
export const glide = (x: number): number => 1 - (1 - clamp01(x)) ** 4;
