/**
 * Times and the curve of the interface for framer-motion, which counts in seconds and cannot read a CSS variable.
 * What exists in both worlds has the same value in design-tokens.css (tests/designTokens.test.ts compares them).
 * Cards, chips and stools have their own times beside their movement (config/cardMotion.ts, components/table/).
 */
export const EASE_GLIDE = [0.22, 1, 0.36, 1] as const;

export const DUR = {
  /** Instead of a movement, for people who asked for less of it. */
  still: 0.12,
  fast: 0.14,
  /** Something goes: shorter than it came. */
  leave: 0.16,
  base: 0.18,
  /** A window, a line of buttons, a message. */
  window: 0.2,
  panel: 0.22,
  slow: 0.24,
  sheet: 0.26,
  /** A row finds its new place in the ranking. */
  row: 0.28,
  /** Comes in from the side or on a sheet of paper. */
  enter: 0.32,
  paper: 0.42,
} as const;
