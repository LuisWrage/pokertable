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
/** Light head: a 3.5px washi dot at a 1440px stage (svg box = 106px, so 1 unit ~ 1.07px). */
const HEAD_R = 1.65;

/** Last 6 seconds: hinoki -> kyoto vermilion. */
export const URGENT_SECS = 6;

/**
 * Escalating andon pulse of the seat on the clock, from the share of turn time left:
 * calm (> 50 %), stronger (25-50 %), urgent (<= 25 %).
 */
export type TurnPhase = 'calm' | 'mid' | 'urgent';
export function turnPhase(remainingRatio: number): TurnPhase {
  if (remainingRatio > 0.5) return 'calm';
  if (remainingRatio > 0.25) return 'mid';
  return 'urgent';
}

export function ringColor(secs: number): string {
  return secs <= URGENT_SECS ? 'var(--accent-vermilion)' : 'var(--wood-hinoki)';
}

/**
 * Flush 2.2px SVG progress arc hugging the stool rim (blueprint .kyoto-turn-svg), with a crisp
 * washi light head riding on the running end of the arc. In the last 6 seconds the arc shifts
 * smoothly to vermilion and breathes slowly (see .kyoto-turn-svg.is-urgent in table.css).
 */
export default function TurnTimerRing({ frac, secs, hero }: Props) {
  const clamped = Math.min(1, Math.max(0, frac));
  const urgent = secs <= URGENT_SECS;
  return (
    <svg className={`kyoto-turn-svg ${hero ? 'is-hero' : ''} ${urgent ? 'is-urgent' : ''}`} viewBox="0 0 100 100" aria-hidden>
      <circle cx="50" cy="50" r={R} fill="none" stroke="rgba(210,194,172,0.16)" strokeWidth="2.2" />
      <circle
        className="kyoto-turn-arc"
        cx="50"
        cy="50"
        r={R}
        fill="none"
        style={{ stroke: ringColor(secs) }}
        strokeWidth="2.2"
        strokeDasharray={C}
        strokeDashoffset={C * (1 - clamped)}
        strokeLinecap="butt"
      />
      {clamped > 0 && (
        <g className="kyoto-turn-head" style={{ transform: `rotate(${clamped * 360}deg)` }}>
          <circle cx={50 + R} cy="50" r={HEAD_R} fill="#EDE6D8" />
        </g>
      )}
    </svg>
  );
}
