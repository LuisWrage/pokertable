import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { PublicSeatState, PublicTableState } from '../../types/protocol';
import { computeActionOptions } from '../common/game';
import {
  EDGE_GLOW,
  STEADY_CUT_MS,
  STEADY_FADE_IN_MS,
  STEADY_FADE_MS,
  dropPulse,
  pushPulse,
  steadyGlow,
  stepEdgeGlow,
  type EdgeGlowTracker,
  type LivePulse,
} from '../../utils/tableEdgeGlow';
import '../../styles/kyoto-edge-glow.css';

interface Props {
  state: PublicTableState | null;
  me: PublicSeatState | null;
  mySeatIndex: number | null;
  /** WORK (camouflage) mode: the overlay is not rendered at all. */
  workMode?: boolean;
}

/**
 * Atmospheric screen-edge glow (desktop and phone): a fixed, click-through overlay whose soft inset light comes in
 * from the screen edges in the Kyoto action colours. Two independent layers (rules in utils/tableEdgeGlow.ts):
 *
 * - Layer A: calm breathing light only while the local hero is on the clock (blue: check possible, orange: a bet
 *   to answer). Fades out in 260ms when the turn ends.
 * - Layer B: one short pulse per real action (hero fold: red, another player's bet / raise: orange, a call after
 *   a raise: blue), keyed by `pulseKey`. Pulses that follow each other quickly overlay instead of restarting, so
 *   the light never drops to 0 and flashes back. A red pulse dims layer A quickly.
 *
 * Only opacity animates; the inset box-shadows themselves are static.
 */
export default function TableEdgeGlow({ state, me, mySeatIndex, workMode = false }: Props) {
  const prevRef = useRef<PublicTableState | null>(null);
  const trackerRef = useRef<EdgeGlowTracker | null>(null);
  const seq = useRef(0);
  const [pulses, setPulses] = useState<LivePulse[]>([]);

  useEffect(() => {
    if (!state) {
      // Back in the lobby / reconnecting: forget everything, the next snapshot only seeds the tracker.
      prevRef.current = null;
      trackerRef.current = null;
      setPulses([]);
      return;
    }
    const step = stepEdgeGlow(prevRef.current, state, mySeatIndex, trackerRef.current);
    prevRef.current = state;
    trackerRef.current = step.tracker;
    if (step.reset) setPulses([]);
    else if (step.pulse) {
      const next: LivePulse = { pulseKey: ++seq.current, color: step.pulse };
      setPulses((live) => pushPulse(live, next));
    }
  }, [state, mySeatIndex]);

  if (workMode || !state) return null;

  const opts = computeActionOptions(state, me);
  const steady = steadyGlow({ isHeroTurn: opts.isMyTurn, callAmount: opts.toCall, workMode });
  const cut = pulses.some((p) => p.color === 'red');
  const fadeMs = cut ? STEADY_CUT_MS : steady === 'none' ? STEADY_FADE_MS : STEADY_FADE_IN_MS;

  return (
    <div className="kyoto-edge-glow" data-qa="edge-glow" data-steady={steady} aria-hidden>
      <div
        className={`kyoto-edge-steady is-${steady}${cut ? ' is-cut' : ''}`}
        style={{ '--fade': `${fadeMs}ms` } as CSSProperties}
      >
        <span className="kyoto-edge-light is-blue" />
        <span className="kyoto-edge-light is-orange" />
      </div>
      {pulses.map((p) => (
        <span
          key={p.pulseKey}
          className={`kyoto-edge-pulse is-${p.color}`}
          data-qa="edge-pulse"
          data-color={p.color}
          style={{ animationDuration: `${EDGE_GLOW[p.color].totalMs}ms` }}
          onAnimationEnd={() => setPulses((live) => dropPulse(live, p.pulseKey))}
        />
      ))}
    </div>
  );
}
