import { useEffect, useRef, useState } from 'react';
import { isUrgent } from '../../utils/turnTimerColor';
import { nextTurnRingState, paintedProgress, turnProgress, type TurnRingState } from '../../utils/turnHandoff';

interface Props {
  /** Server epoch ms when the turn times out (null = no clock: a full, still arc). */
  deadlineTs: number | null;
  /** Full turn time in seconds. */
  timerSec: number;
  /** Seat is on the clock. The clock stays mounted on every seat; this only fades it in and out. */
  active: boolean;
}

/** Drawing area of everything that runs along the rim, 100 = the diameter of the stool: 12 units of room on each side.
 *  `.kyoto-timer-ring`, `.kyoto-stool-img` and `.kyoto-win-rim` are larger than the stool by the same 12 %. */
export const RIM_VIEWBOX = '-12 -12 124 124';

/** The track begins under the rim (its edge lies at 49.5), so no floor shows between the two, and ends at 59.6. */
const TRACK = { r: 53.9, width: 11.4 };
/** The arc lies in the track with a dark line on both sides. */
const ARC = { r: 54.8, width: 6.8 };
const C = 2 * Math.PI * ARC.r;

/**
 * The clock around the stool of whoever has the turn (own seat, opponents and bots alike): a dark track outside the
 * rim and in it one yellow arc that gets shorter evenly, from 12 o'clock on. In the last seconds the track turns red.
 * requestAnimationFrame moves the arc on the one running clock; React renders nothing per frame.
 *
 * Soft hand-over (utils/turnHandoff.ts): mounted on every occupied stool. When the turn moves on, the clock keeps its
 * last progress and colour while it leaves; the next one comes in its place.
 */
export default function TurnTimerRing({ deadlineTs, timerSec, active }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const arcRef = useRef<SVGCircleElement>(null);
  const lastPainted = useRef<number | null>(null);
  // State adjusted during render: the fade class changes in the same commit as the turn.
  const [ring, setRing] = useState<TurnRingState>(() => nextTurnRingState('never', active));
  const nextRing = nextTurnRingState(ring, active);
  if (nextRing !== ring) setRing(nextRing);

  useEffect(() => {
    let raf = 0;
    const paint = () => {
      const now = Date.now();
      const p = paintedProgress(active, turnProgress(deadlineTs, timerSec, now), lastPainted.current);
      lastPainted.current = p;
      arcRef.current?.setAttribute('stroke-dashoffset', String(C * (1 - p)));
      if (active) svgRef.current?.toggleAttribute('data-urgent', isUrgent(deadlineTs, now));
      if (active && deadlineTs !== null && p > 0) raf = window.requestAnimationFrame(paint);
    };
    paint();
    return () => window.cancelAnimationFrame(raf);
  }, [deadlineTs, timerSec, active]);

  return (
    <svg
      ref={svgRef}
      className={`kyoto-timer-ring is-${ring}`}
      data-qa={active ? 'turn-timer-ring' : undefined}
      data-turn={ring}
      viewBox={RIM_VIEWBOX}
      aria-hidden
    >
      <circle className="kyoto-timer-track" cx="50" cy="50" r={TRACK.r} fill="none" strokeWidth={TRACK.width} />
      <circle
        ref={arcRef}
        className="kyoto-timer-arc"
        cx="50"
        cy="50"
        r={ARC.r}
        fill="none"
        strokeWidth={ARC.width}
        strokeLinecap="round"
        strokeDasharray={C}
        transform="rotate(-90 50 50)"
      />
    </svg>
  );
}
