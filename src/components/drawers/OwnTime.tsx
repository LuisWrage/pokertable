import type { PublicTableState } from '../../../shared/types/protocol';
import TimeBar from '../ui/TimeBar';

/** The own turn runs on behind the open drawer: its time stays in sight, on top of everything that scrolls. */
export default function OwnTime({ state, playerId }: { state: PublicTableState; playerId: string | null | undefined }) {
  const turn = state.activeSeatIndex === null ? null : state.seats[state.activeSeatIndex];
  if (!playerId || turn?.playerId !== playerId) return null;
  return <TimeBar className="own-time" deadlineTs={state.turnDeadlineTs} totalMs={(state.turnTotalSec ?? state.config.turnTimerSec) * 1000} />;
}
