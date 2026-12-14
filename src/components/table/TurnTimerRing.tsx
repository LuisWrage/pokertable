import type { CSSProperties } from 'react';

interface Props {
  /** Fraction of the turn time left, 0..1. */
  frac: number;
  /** Whole seconds left (ceil). */
  secs: number;
  hero: boolean;
}

// Mirrors --pt-stool-d / --pt-stool-d-hero / --pt-ring-gap / --pt-ring-stroke (cqw).
const STOOL = { opp: 7.4, hero: 8.4 } as const;
const GAP = 0.15;
const STROKE = 0.4;

export function ringColor(frac: number, secs: number): string {
  if (secs <= 5) return 'var(--timer-crimson)';
  if (frac > 0.5) return 'var(--timer-gold)';
  return 'var(--timer-amber)';
}

/**
 * Precise SVG progress ring hugging the stool rim. The arc always ends at 12 o'clock and
 * its free end sweeps clockwise (svg is mirrored + rotated in CSS).
 */
export default function TurnTimerRing({ frac, secs, hero }: Props) {
  const stool = hero ? STOOL.hero : STOOL.opp;
  const outer = stool + 2 * (GAP + STROKE);
  const r = ((stool / 2 + GAP + STROKE / 2) / outer) * 100;
  const sw = (STROKE / outer) * 100;
  const c = 2 * Math.PI * r;
  const clamped = Math.min(1, Math.max(0, frac));
  const style: CSSProperties = { width: `${outer}cqw`, height: `${outer}cqw` };
  return (
    <svg className="pt-ring" viewBox="0 0 100 100" style={style} aria-hidden>
      <circle className="pt-ring-track" cx="50" cy="50" r={r} strokeWidth={sw} />
      <circle
        className="pt-ring-arc"
        cx="50"
        cy="50"
        r={r}
        strokeWidth={sw}
        strokeDasharray={c}
        strokeDashoffset={c * (1 - clamped)}
        style={{ stroke: ringColor(clamped, secs) }}
      />
    </svg>
  );
}
