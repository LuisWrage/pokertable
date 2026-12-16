import { useEffect, useRef } from 'react';
import { TURN_TIMER_FAST_PULSE, getTurnTimerColor } from '../../utils/turnTimerColor';

interface Props {
  /** Server epoch ms when the turn times out (null = no clock: calm full white ring). */
  deadlineTs: number | null;
  /** Full turn time in seconds. */
  timerSec: number;
  hero: boolean;
}

/** Stroke centre on the outer edge of the stool's hinoki rim (rim edge = 49.5% of the box, stroke 3.8 units). */
const R = 51.4;
const C = 2 * Math.PI * R;

/** Last 6 seconds: the seat's seconds tag turns urgent. */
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

function progressOf(deadlineTs: number | null, timerSec: number): number {
  if (deadlineTs === null || timerSec <= 0) return 1;
  return Math.min(1, Math.max(0, (deadlineTs - Date.now()) / (timerSec * 1000)));
}

/**
 * Turn timer contour around the stool of the player on the clock (hero, opponents and bots): a soft white track and a
 * slightly thicker arc that runs down smoothly from 12 o'clock at 60 fps (requestAnimationFrame, no React render per
 * frame) and shifts white -> yellow -> orange -> red with a soft glow in the same colour (getTurnTimerColor).
 *
 * Two identical arc layers carry the breathing pulse (calm 1.8s, fast 0.95s in the last 20 %); the tempo change is a
 * 450ms cross-fade between them, so no animation ever restarts. Lives inside the stool body, so it scales with the
 * active / sticker lift of the stool. Unmounts the moment the turn moves on.
 */
export default function TurnTimerRing({ deadlineTs, timerSec, hero }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const arcs = useRef<Array<SVGCircleElement | null>>([]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    let raf = 0;
    let lastFast: boolean | null = null;
    const paint = () => {
      const p = progressOf(deadlineTs, timerSec);
      const color = getTurnTimerColor(p);
      const offset = String(C * (1 - p));
      for (const arc of arcs.current) {
        if (!arc) continue;
        arc.setAttribute('stroke-dashoffset', offset);
        arc.style.stroke = color.css;
      }
      svg.style.filter = color.glow;
      const fast = deadlineTs !== null && p <= TURN_TIMER_FAST_PULSE;
      if (fast !== lastFast) {
        svg.classList.toggle('is-fast', fast);
        lastFast = fast;
      }
      if (deadlineTs !== null && p > 0) raf = window.requestAnimationFrame(paint);
    };
    paint();
    return () => window.cancelAnimationFrame(raf);
  }, [deadlineTs, timerSec]);

  const arc = (i: number) => (
    <circle
      ref={(el) => {
        arcs.current[i] = el;
      }}
      className="kyoto-timer-arc"
      cx="50"
      cy="50"
      r={R}
      fill="none"
      strokeWidth="3.8"
      strokeLinecap="round"
      strokeDasharray={C}
      strokeDashoffset={0}
      transform="rotate(-90 50 50)"
    />
  );

  return (
    <svg
      ref={svgRef}
      className={`kyoto-timer-ring ${hero ? 'is-hero' : ''} ${deadlineTs === null ? 'is-idle' : ''}`}
      data-qa="turn-timer-ring"
      viewBox="0 0 100 100"
      aria-hidden
    >
      <circle className="kyoto-timer-track" cx="50" cy="50" r={R} fill="none" strokeWidth="3.4" />
      <g className="kyoto-timer-layer is-calm">
        <g className="kyoto-timer-breath">{arc(0)}</g>
      </g>
      <g className="kyoto-timer-layer is-fast">
        <g className="kyoto-timer-breath">{arc(1)}</g>
      </g>
    </svg>
  );
}
