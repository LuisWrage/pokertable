import { useState, type CSSProperties } from 'react';
import { soundEngine } from '../../audio/soundEngine';
import type { ClientMessage, PublicSeatState, PublicTableState } from '../../../shared/types/protocol';

/** Time that runs out, as a line that gets shorter. It stands still while the table is paused (`deadlineTs` null). */
function TimeLine({ deadlineTs, totalMs }: { deadlineTs: number | null; totalMs: number }) {
  const [left] = useState(() => (deadlineTs === null ? totalMs : Math.max(0, deadlineTs - Date.now())));
  return (
    <span className="deal-time" aria-hidden>
      <span style={{ '--from': Math.min(1, left / totalMs), animationDuration: `${left}ms`, animationPlayState: deadlineTs === null ? 'paused' : 'running' } as CSSProperties} />
    </span>
  );
}

/** Length of both waits (ms), as the server plays them (`party/table/options.ts`). Only the line is drawn from it. */
const CHOICE_MS = 3000;
const DISCARD_MS = 10_000;

/** The own seat has the button and the table waits for its answer. */
export const choosesDeal = (state: PublicTableState, me: PublicSeatState | null): boolean => !!me && state.dealChoice?.playerId === me.playerId;

/** The dealer's two buttons, in the place where fold, call and raise stand later. */
export function DealChoice({ state, send, place }: { state: PublicTableState; send: (msg: ClientMessage) => void; place: 'phone' | 'console' | 'column' }) {
  const { deadlineTs = null } = state.dealChoice ?? {};
  const choose = (cards: 2 | 3) => {
    soundEngine.unlock();
    send({ type: 'table:chooseDeal', cards });
  };
  const phone = place === 'phone';
  const frame = phone ? 'm-dock' : place === 'column' ? 'kyoto-col' : 'kyoto-action-dock is-plain';
  const button = (cards: 2 | 3, look: 'call' | 'raise') => (
    <button type="button" className={phone ? `m-btn m-btn--${look}` : `kyoto-btn kyoto-btn-${look}`} data-qa={`deal-${cards}`} disabled={state.isPaused} onClick={() => choose(cards)}>
      {cards} Karten
    </button>
  );
  return (
    <div className={`${frame} deal-choice`} role="group" aria-label="Wie viele Karten gibt es?" data-qa="deal-choice">
      <TimeLine key={deadlineTs} deadlineTs={deadlineTs} totalMs={CHOICE_MS} />
      <div className={phone ? 'm-actions' : place === 'column' ? 'deal-choice-column' : 'kyoto-action-row'}>
        {button(2, 'call')}
        {button(3, 'raise')}
      </div>
    </div>
  );
}

/** Beside the own three cards: what to do, and how long there is for it. */
export function DiscardNote({ state }: { state: PublicTableState }) {
  if (!state.discard) return null;
  const { deadlineTs } = state.discard;
  return (
    <div className="discard-note" data-qa="discard-note">
      <span>Welche legst du weg?</span>
      <TimeLine key={deadlineTs} deadlineTs={deadlineTs} totalMs={DISCARD_MS} />
    </div>
  );
}
