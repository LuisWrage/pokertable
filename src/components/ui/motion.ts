type Curve = [number, number, number, number];

/**
 * Durations (seconds) and curves of design-tokens.css for framer-motion and `element.animate`. CSS reads the tokens
 * themselves; tests/designTokens.test.ts keeps the two lists equal.
 */
export const DUR = { press: 0.06, release: 0.16, snap: 0.18, enter: 0.22, leave: 0.14, move: 0.32, calm: 0.12 } as const;

export const EASE: Record<'spring' | 'out' | 'in' | 'glide', Curve> = {
  spring: [0.3, 1.5, 0.5, 1],
  out: [0.2, 0.9, 0.3, 1],
  in: [0.5, 0, 0.8, 0.4],
  glide: [0.4, 0, 0.2, 1],
};

export const cssCurve = (curve: Curve): string => `cubic-bezier(${curve.join(', ')})`;
