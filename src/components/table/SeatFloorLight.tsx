import { useNow } from '../../hooks/useNow';
import { MOTION, type SeatActionEvent } from '../../hooks/useSeatActionEvents';
import { turnPhase } from './TurnTimerRing';

interface Props {
  /** Seat is on the clock: the andon light pools on the basalt floor under the stool. */
  active: boolean;
  /** The viewer's own seat (win light: short jade flash instead of the double pulse). */
  hero?: boolean;
  /** Full turn time (s): drives the escalating pulse via remainingMs / totalMs. */
  timerSec?: number;
  deadlineTs: number | null;
  /** Standing terracotta under-light while the seat is all-in. */
  allin: boolean;
  /** Live events of this seat (raise sweep, check / call flash, win light). */
  fx: SeatActionEvent[];
}

/**
 * Floor light layer under one stool (rendered below the stool, above the floor and table rim).
 * Every layer is a fixed radial gradient: only opacity and transform animate.
 * - andon: hinoki pool while on the clock; it breathes faster and wider as the turn runs out
 *   (calm > 50 %: 1.8s / 1.09, mid 25-50 %: 1.1s / 1.18 amber, urgent <= 25 %: 0.62s / 1.30 vermilion)
 * - terracotta: one 580ms warm sweep per bet/raise; standing while all-in
 * - blue: 520ms aizome flash on the basalt for every check / call
 * - jade: hero win flash (900ms) or opponent win double pulse (1.8s)
 */
export default function SeatFloorLight({ active, hero = false, timerSec = 0, deadlineTs, allin, fx }: Props) {
  const timed = active && deadlineTs !== null;
  const now = useNow(timed);
  const remaining = timed && deadlineTs !== null ? Math.max(0, deadlineTs - now) : 0;
  const ratio = timerSec > 0 ? Math.min(1, remaining / (timerSec * 1000)) : 1;
  const phase = timed ? turnPhase(ratio) : null;
  const classes = ['kyoto-floor-light', active ? 'is-active' : '', phase ? `is-${phase}` : '', allin ? 'is-allin' : '']
    .filter(Boolean)
    .join(' ');
  return (
    <div className={classes} aria-hidden>
      <span className="kyoto-andon">
        <span className="kyoto-andon-hinoki" />
        <span className="kyoto-andon-amber" />
        <span className="kyoto-andon-vermilion" />
      </span>
      <span className="kyoto-floor-terracotta" />
      {fx.map((ev) => {
        const delay = { animationDelay: `${ev.delay}s` };
        if (ev.kind === 'bet' || ev.kind === 'raise') return <span key={ev.id} className="kyoto-floor-sweep" style={delay} />;
        if (ev.kind === 'check' || ev.kind === 'call') return <span key={ev.id} className="kyoto-floor-blue" style={delay} />;
        if (ev.kind === 'win') {
          const at = { animationDelay: `${ev.delay + MOTION.toWinner * 0.6}s` };
          return <span key={ev.id} className={`kyoto-floor-jade ${hero ? 'is-hero' : 'is-opp'}`} style={at} />;
        }
        return null;
      })}
    </div>
  );
}
