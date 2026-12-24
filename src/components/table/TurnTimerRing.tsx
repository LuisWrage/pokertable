import { useEffect, useRef, useState } from 'react';
import { TURN_TIMER_FAST_PULSE, getTurnTimerColor } from '../../utils/turnTimerColor';
import { nextTurnRingState, paintedProgress, turnProgress, type TurnRingState } from '../../utils/turnHandoff';

interface Props {
  /** Server epoch ms when the turn times out (null = no clock: calm full white ring). */
  deadlineTs: number | null;
  /** Full turn time in seconds. */
  timerSec: number;
  hero: boolean;
  /** Seat is on the clock. The ring stays mounted on every seat; this only fades it in / out (default true). */
  active?: boolean;
}

/** The ring lies under the stool (rim edge = 49.5 units) and reaches 2 units below it, so no light can show between the
 *  two, also while the ring breathes. What is seen of the arc is 3.8 units wide. */
const R = 50.4;
const ARC_WIDTH = 5.8;
const TRACK_WIDTH = 5.4;
const C = 2 * Math.PI * R;

/** Drawing area of everything that runs along the rim: 8 units of room on each side (`.kyoto-timer-ring`,
 *  `.kyoto-stool-img` and `.kyoto-raise-sweep` are larger than the stool by the same 8 %). Safari cuts a moving SVG off at its box. */
export const RIM_VIEWBOX = '-8 -8 116 116';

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

/**
 * Turn timer contour around the stool of the player on the clock (hero, opponents and bots): a soft white track and a
 * slightly thicker arc that runs down smoothly from 12 o'clock at 60 fps (requestAnimationFrame, no React render per
 * frame) and shifts white -> yellow -> orange -> red with a soft glow in the same colour (getTurnTimerColor).
 *
 * Two identical arc layers carry the breathing pulse (calm 1.8s, fast 0.95s in the last 20 %); the tempo change is a
 * 450ms cross-fade between them, so no animation ever restarts. Lives inside the stool body, so it scales with the
 * active / sticker lift of the stool.
 *
 * Soft hand-over (utils/turnHandoff.ts): the ring is mounted on every occupied stool. When the turn moves on it
 * keeps its last progress and colour and fades out in 200ms; the next seat's ring fades in over 220ms.
 */
export default function TurnTimerRing({ deadlineTs, timerSec, hero, active = true }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const arcs = useRef<Array<SVGCircleElement | null>>([]);
  const lastPainted = useRef<number | null>(null);
  // State adjusted during render: the fade class changes in the same commit as the turn.
  const [ring, setRing] = useState<TurnRingState>(() => nextTurnRingState('never', active));
  const nextRing = nextTurnRingState(ring, active);
  if (nextRing !== ring) setRing(nextRing);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    let raf = 0;
    let lastFast: boolean | null = null;
    const paint = () => {
      // Off the clock: the last painted progress and colour stay frozen under the fade-out.
      const p = paintedProgress(active, turnProgress(deadlineTs, timerSec, Date.now()), lastPainted.current);
      lastPainted.current = p;
      const color = getTurnTimerColor(p);
      const offset = String(C * (1 - p));
      for (const arc of arcs.current) {
        if (!arc) continue;
        arc.setAttribute('stroke-dashoffset', offset);
        arc.style.stroke = color.css;
      }
      svg.style.filter = color.glow;
      const fast = active && deadlineTs !== null && p <= TURN_TIMER_FAST_PULSE;
      if (active && fast !== lastFast) {
        svg.classList.toggle('is-fast', fast);
        lastFast = fast;
      }
      if (active && deadlineTs !== null && p > 0) raf = window.requestAnimationFrame(paint);
    };
    paint();
    return () => window.cancelAnimationFrame(raf);
  }, [deadlineTs, timerSec, active]);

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
      strokeWidth={ARC_WIDTH}
      strokeLinecap="round"
      strokeDasharray={C}
      strokeDashoffset={0}
      transform="rotate(-90 50 50)"
    />
  );

  return (
    <svg
      ref={svgRef}
      className={`kyoto-timer-ring is-${ring} ${hero ? 'is-hero' : ''} ${active && deadlineTs === null ? 'is-idle' : ''}`}
      data-qa={active ? 'turn-timer-ring' : undefined}
      data-turn={ring}
      viewBox={RIM_VIEWBOX}
      aria-hidden
    >
      <circle className="kyoto-timer-track" cx="50" cy="50" r={R} fill="none" strokeWidth={TRACK_WIDTH} />
      <g className="kyoto-timer-layer is-calm">
        <g className="kyoto-timer-breath">{arc(0)}</g>
      </g>
      <g className="kyoto-timer-layer is-fast">
        <g className="kyoto-timer-breath">{arc(1)}</g>
      </g>
    </svg>
  );
}
