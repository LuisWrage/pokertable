/**
 * Times, the curve and the ways the pieces of the interface come and go, for framer-motion, which counts in seconds and
 * cannot read a CSS variable. What exists in both worlds has the same value in design-tokens.css
 * (tests/designTokens.test.ts compares them).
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
  slow: 0.22,
  sheet: 0.28,
  /** A row finds its new place in the ranking. */
  row: 0.28,
  /** Comes in from the side or on a sheet of paper. */
  enter: 0.32,
  paper: 0.42,
} as const;

/*
 * Coming and going, spread onto a motion element (`<motion.div {...DIALOG}>`). Only transform and opacity move, and
 * going is shorter than coming. Whoever asked for less motion gets the opacity alone (MotionConfig in main.tsx).
 * Going is only seen under an AnimatePresence.
 */
const glide = (duration: number) => ({ duration, ease: EASE_GLIDE });
const GO = glide(DUR.leave);

/** The dark that falls over the room behind a window. */
export const FADE = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: glide(DUR.window) },
  exit: { opacity: 0, transition: GO },
};
/** A question in front of the table. */
export const DIALOG = {
  initial: { opacity: 0, y: 8, scale: 0.98 },
  animate: { opacity: 1, y: 0, scale: 1, transition: glide(DUR.window) },
  exit: { opacity: 0, y: 8, scale: 0.98, transition: GO },
};
/** A window or popover, which opens where it stands. */
export const WINDOW = {
  initial: { opacity: 0, scale: 0.96 },
  animate: { opacity: 1, scale: 1, transition: glide(DUR.window) },
  exit: { opacity: 0, scale: 0.96, transition: GO },
};
/** A toast or note, from above. */
export const TOAST = {
  initial: { opacity: 0, y: -8 },
  animate: { opacity: 1, y: 0, transition: glide(DUR.window) },
  exit: { opacity: 0, y: -6, transition: GO },
};
/** A sheet from the foot of the screen. It does not fade, so with less motion its user takes FADE. */
export const SHEET = {
  initial: { y: '100%' },
  animate: { y: 0, transition: glide(DUR.sheet) },
  exit: { y: '100%', transition: GO },
};
/** A sheet from the right side, likewise. */
export const DRAWER = {
  initial: { x: '100%' },
  animate: { x: 0, transition: glide(DUR.sheet) },
  exit: { x: '100%', transition: GO },
};
/** A large pane of glass that floats over the lobby: it rises the last bit into its place and sinks back. */
export const PANE = {
  initial: { opacity: 0, y: 32 },
  animate: { opacity: 1, y: 0, transition: glide(DUR.sheet) },
  exit: { opacity: 0, y: 24, transition: GO },
};
