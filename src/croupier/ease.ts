export const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
export const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
/** Soft start and end. */
export const smooth = (x: number): number => clamp01(x) ** 2 * (3 - 2 * clamp01(x));
/** Quick start and a long calm end, like --ease-glide. */
export const glide = (x: number): number => 1 - (1 - clamp01(x)) ** 4;

/** A value that follows its goal softly, keeps its speed when the goal changes and never swings over it. */
export interface Follower {
  at: number;
  speed: number;
}
export function follow(f: Follower, goal: number, quick: number, seconds: number): void {
  const off = f.at - goal;
  const push = (f.speed + quick * off) * seconds;
  const left = Math.exp(-quick * seconds);
  f.at = goal + (off + push) * left;
  f.speed = (f.speed - quick * push) * left;
}
/**
 * The way of something heavy and round: it starts from rest and arrives at x = 1. With `swing` 1 it runs a touch too
 * far (4 % of the way) and comes back, with 0 it only runs out.
 */
export const rollOut = (x: number, swing: number): number =>
  mix(1 - Math.exp(-8 * x) * (1 + 8 * x), 1 - Math.exp(-5.2 * x) * (Math.cos(5 * x) + 1.04 * Math.sin(5 * x)), swing);
