import type { ClientMessage, PublicSeatState, PublicTableState } from '../../../shared/types/protocol';
import TimeBar from '../ui/TimeBar';
import TimedChoice, { type ChoicePlace } from './TimedChoice';

const CHOICE_MS = 3000;
const DISCARD_MS = 10_000;

/** The own seat has the button and the table waits for its answer. */
export const choosesDeal = (state: PublicTableState, me: PublicSeatState | null): boolean => !!me && state.dealChoice?.playerId === me.playerId;

export function DealChoice({ state, send, place }: { state: PublicTableState; send: (msg: ClientMessage) => void; place: ChoicePlace }) {
  const answer = (cards: 2 | 3) => ({ word: `${cards} Karten`, qa: `deal-${cards}`, choose: () => send({ type: 'table:chooseDeal', cards }) });
  return (
    <TimedChoice
      label="Wie viele Karten gibt es?" qa="deal-choice" answers={[answer(2), answer(3)]}
      deadlineTs={state.dealChoice?.deadlineTs ?? null} totalMs={CHOICE_MS} paused={state.isPaused} place={place}
    />
  );
}

/** Beside the own three cards: what to do, and how long there is for it. */
export function DiscardNote({ state }: { state: PublicTableState }) {
  if (!state.discard) return null;
  const { deadlineTs } = state.discard;
  return (
    <div className="discard-note" data-qa="discard-note">
      <span>Welche legst du weg?</span>
      <TimeBar deadlineTs={deadlineTs} totalMs={DISCARD_MS} />
    </div>
  );
}
