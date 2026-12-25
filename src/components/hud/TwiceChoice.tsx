import type { ClientMessage, PublicSeatState, PublicTableState } from '../../../shared/types/protocol';
import TimedChoice, { type ChoicePlace } from './TimedChoice';

const TWICE_MS = 8000;

/** All-in, and the table still waits for this player's word on a second board. */
export const choosesTwice = (state: PublicTableState, me: PublicSeatState | null): boolean => !!me && !!state.twiceOffer?.waiting.includes(me.playerId);

export default function TwiceChoice({ state, send, place }: { state: PublicTableState; send: (msg: ClientMessage) => void; place: ChoicePlace }) {
  const answer = (twice: boolean) => ({
    word: twice ? 'Zweimal' : 'Einmal', qa: twice ? 'twice-yes' : 'twice-no', choose: () => send({ type: 'table:runTwice', handId: state.handId, twice }),
  });
  return (
    <TimedChoice
      label="Wie oft kommen die restlichen Karten?" qa="twice-choice" answers={[answer(false), answer(true)]}
      deadlineTs={state.twiceOffer?.deadlineTs ?? null} totalMs={TWICE_MS} paused={state.isPaused} place={place}
    />
  );
}
