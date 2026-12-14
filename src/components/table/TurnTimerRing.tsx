interface Props {
  /** Fraction of the turn time left, 0..1. */
  frac: number;
  /** Whole seconds left (ceil). */
  secs: number;
  hero: boolean;
}

/** Stroke centre sits just outside the stool's hinoki rim (rim edge = 49.5% of the box). */
const R = 50.65;
const C = 2 * Math.PI * R;

export function ringColor(secs: number): string {
  return secs <= 6 ? 'var(--accent-vermilion)' : 'var(--wood-hinoki)';
}

/** Flush 2.2px SVG progress arc hugging the stool rim (blueprint .kyoto-turn-svg). */
export default function TurnTimerRing({ frac, secs, hero }: Props) {
  const clamped = Math.min(1, Math.max(0, frac));
  return (
    <svg className={`kyoto-turn-svg ${hero ? 'is-hero' : ''}`} viewBox="0 0 100 100" aria-hidden>
      <circle cx="50" cy="50" r={R} fill="none" stroke="rgba(210,194,172,0.16)" strokeWidth="2.2" />
      <circle
        className="kyoto-turn-arc"
        cx="50"
        cy="50"
        r={R}
        fill="none"
        stroke={ringColor(secs)}
        strokeWidth="2.2"
        strokeDasharray={C}
        strokeDashoffset={C * (1 - clamped)}
        strokeLinecap="butt"
      />
    </svg>
  );
}
