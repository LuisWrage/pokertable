import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { PublicSeatState, PublicTableState } from '../../types/protocol';
import { computeActionOptions } from '../common/game';
import {
  EDGE_GLOW,
  STEADY_FADE_MS,
  steadyGlow,
  stepEdgeGlow,
  type EdgeGlowTracker,
  type PulseColor,
} from '../../utils/tableEdgeGlow';
import '../../styles/kyoto-edge-glow.css';

interface Props {
  state: PublicTableState | null;
  me: PublicSeatState | null;
  mySeatIndex: number | null;
  /** WORK (camouflage) mode: the overlay is not rendered at all. */
  workMode?: boolean;
}

interface Pulse {
  /** Unique per fired pulse: remounts the one-shot layer, so the animation always starts from 0. */
  pulseKey: number;
  color: PulseColor;
}

/**
 * Atmospheric screen-edge glow (desktop and phone): a fixed, click-through overlay whose soft inset light comes in
 * from the screen edges in the Kyoto action colours. Two independent layers (rules in utils/tableEdgeGlow.ts):
 *
 * - Layer A: calm breathing light only while the local hero is on the clock (blue: check possible, orange: a bet
 *   to answer). Fades out in 260ms when the turn ends.
 * - Layer B: one short pulse per real action (hero fold: red, another player's bet / raise: orange, a call after
 *   a raise: blue), keyed by `pulseKey`. A red pulse cuts layer A at once.
 *
 * Only opacity animates; the inset box-shadows themselves are static.
 */
export default function TableEdgeGlow({ state, me, mySeatIndex, workMode = false }: Props) {
  const prevRef = useRef<PublicTableState | null>(null);
  const trackerRef = useRef<EdgeGlowTracker | null>(null);
  const seq = useRef(0);
  const [pulse, setPulse] = useState<Pulse | null>(null);

  useEffect(() => {
    if (!state) {
      // Back in the lobby / reconnecting: forget everything, the next snapshot only seeds the tracker.
      prevRef.current = null;
      trackerRef.current = null;
      setPulse(null);
      return;
    }
    const step = stepEdgeGlow(prevRef.current, state, mySeatIndex, trackerRef.current);
    prevRef.current = state;
    trackerRef.current = step.tracker;
    if (step.reset) setPulse(null);
    else if (step.pulse) setPulse({ pulseKey: ++seq.current, color: step.pulse });
  }, [state, mySeatIndex]);

  if (workMode || !state) return null;

  const opts = computeActionOptions(state, me);
  const steady = steadyGlow({ isHeroTurn: opts.isMyTurn, callAmount: opts.toCall, workMode });
  const cut = pulse?.color === 'red';
  const pulseCfg = pulse ? EDGE_GLOW[pulse.color] : null;

  return (
    <div className="kyoto-edge-glow" data-qa="edge-glow" data-steady={steady} aria-hidden>
      <div
        className={`kyoto-edge-steady is-${steady}${cut ? ' is-cut' : ''}`}
        style={{ '--fade': `${STEADY_FADE_MS}ms` } as CSSProperties}
      >
        <span className="kyoto-edge-light is-blue" />
        <span className="kyoto-edge-light is-orange" />
      </div>
      {pulse && pulseCfg && (
        <span
          key={pulse.pulseKey}
          className={`kyoto-edge-pulse is-${pulse.color}`}
          data-qa="edge-pulse"
          data-color={pulse.color}
          style={{ animationDuration: `${pulseCfg.totalMs}ms` }}
          onAnimationEnd={() => setPulse((p) => (p && p.pulseKey === pulse.pulseKey ? null : p))}
        />
      )}
    </div>
  );
}
