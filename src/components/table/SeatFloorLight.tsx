import { useNow } from '../../hooks/useNow';
import type { SeatActionEvent } from '../../hooks/useSeatActionEvents';
import { URGENT_SECS } from './TurnTimerRing';

interface Props {
  /** Seat is on the clock: the andon light pools on the basalt floor under the stool. */
  active: boolean;
  deadlineTs: number | null;
  /** Standing terracotta under-light while the seat is all-in. */
  allin: boolean;
  /** Live events of this seat (raise sweep, win bloom). */
  fx: SeatActionEvent[];
}

/**
 * Floor light layer under one stool (rendered below the stool, above the floor and table rim).
 * Every layer is a fixed radial gradient: only its opacity animates.
 * - andon: washi/hinoki pool while on the clock (280ms fade); crossfades to vermilion in the
 *   last 6 seconds and breathes 1.6s, opacity 0.78 <-> 1
 * - terracotta: one 580ms warm sweep per bet/raise; standing while all-in
 * - lantern: 2.2s warm bloom when this seat wins a pot
 */
export default function SeatFloorLight({ active, deadlineTs, allin, fx }: Props) {
  const timed = active && deadlineTs !== null;
  const now = useNow(timed);
  const urgent = timed && deadlineTs !== null && Math.ceil(Math.max(0, deadlineTs - now) / 1000) <= URGENT_SECS;
  const classes = ['kyoto-floor-light', active ? 'is-active' : '', urgent ? 'is-urgent' : '', allin ? 'is-allin' : '']
    .filter(Boolean)
    .join(' ');
  return (
    <div className={classes} aria-hidden>
      <span className="kyoto-andon">
        <span className="kyoto-andon-hinoki" />
        <span className="kyoto-andon-vermilion" />
      </span>
      <span className="kyoto-floor-terracotta" />
      {fx.map((ev) =>
        ev.kind === 'bet' || ev.kind === 'raise' ? (
          <span key={ev.id} className="kyoto-floor-sweep" style={{ animationDelay: `${ev.delay}s` }} />
        ) : ev.kind === 'win' ? (
          <span key={ev.id} className="kyoto-floor-lantern" style={{ animationDelay: `${ev.delay}s` }} />
        ) : null,
      )}
    </div>
  );
}
