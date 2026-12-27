import type { PublicTableState } from '../../../shared/types/protocol';
import { useNowUntil } from '../../hooks/useNow';
import { isUrgent, secondsLeft } from '../../utils/turnTimerColor';
import TimeBar from '../ui/TimeBar';

/** The own turn runs on behind the open drawer: what the bar means and the seconds that are left, by the clock of the stool. */
export default function OwnTime({ state, playerId }: { state: PublicTableState; playerId: string | null | undefined }) {
  const turn = state.activeSeatIndex === null ? null : state.seats[state.activeSeatIndex];
  const mine = !!playerId && turn?.playerId === playerId;
  const deadlineTs = mine ? state.turnDeadlineTs : null;
  const now = useNowUntil(deadlineTs ?? 0);
  if (!mine) return null;
  return (
    <div className="own-time" data-qa="own-time">
      <p className="own-time-words">
        <span>Du bist am Zug</span>
        {deadlineTs !== null && <span className={`num${isUrgent(deadlineTs, now) ? ' is-urgent' : ''}`}>{secondsLeft(deadlineTs, now)} s</span>}
      </p>
      <TimeBar deadlineTs={deadlineTs} totalMs={(state.turnTotalSec ?? state.config.turnTimerSec) * 1000} />
    </div>
  );
}
