import type { MouseEvent, Ref } from 'react';
import type { PlayerActionType, PublicTableState } from '../../../shared/types/protocol';
import type { RaiseButtonView } from '../../utils/actionSession';
import type { ActionOptions } from '../common/game';
import Button from '../ui/Button';
import TimeBar from '../ui/TimeBar';

interface Props {
  state: PublicTableState;
  opts: ActionOptions;
  /** What Bet / Raise says and sends for the current amount. */
  view: RaiseButtonView;
  /** An amount was touched (phone held upright: its controls are open): from here on Raise is the button that sends it. */
  chosen: boolean;
  /** What was sent and the table has not answered yet: its button stays down until then. */
  pending: PlayerActionType | null;
  fmt: (n: number) => string;
  onFold: () => void;
  onCheckCall: () => void;
  /** First press: choose the amount. Second press: send it. */
  onRaise: () => void;
  raiseRef?: Ref<HTMLButtonElement>;
  /** The dock of a phone held upright: the amount of the raise stands on its button once the amount controls are open. */
  dock?: boolean;
}

/** A tap on a button leaves the focus in the amount field: the keyboard of the phone stays, and nothing moves under the finger. */
const keepFocus = (e: MouseEvent) => {
  if (document.activeElement instanceof HTMLInputElement) e.preventDefault();
};

/**
 * Fold, Check / Call and Bet / Raise with the time for the answer above them: the same three buttons in the same order
 * on every layout. Exactly one of them is yellow: Check / Call, or Raise once an amount was chosen that it can send.
 */
export default function ActionKeys({ state, opts, view, chosen, pending, fmt, onFold, onCheckCall, onRaise, raiseRef, dock = false }: Props) {
  const name = (key: 'fold' | 'call' | 'raise') => (dock ? `m-btn m-btn--${key}` : `kyoto-btn kyoto-btn-${key}`);
  const amount = (n: string, qa?: string) => (
    <span className={`act-num ${dock ? 'm-btn-amt' : 'kyoto-btn-sub'}${n.length > 9 ? ' is-long' : n.length > 7 ? ' is-mid' : ''}`} data-qa={qa}>
      {n}
    </span>
  );
  const shown = chosen || !dock || view.word === 'All-In';
  const sends = chosen && !view.short;
  const calls = pending === 'check' || pending === 'call' || (pending === 'allin' && opts.callIsAllIn);
  const down = (it: boolean) => (it ? 'pressed' : undefined);
  return (
    <>
      <TimeBar className="act-time" deadlineTs={state.turnDeadlineTs} totalMs={(state.turnTotalSec ?? state.config.turnTimerSec) * 1000} />
      <div className={`act-keys${dock ? ' m-actions' : ''}`} onMouseDown={keepFocus}>
        <Button kind="quiet" size="l" display className={name('fold')} data-action="fold" data-state={down(pending === 'fold')} aria-keyshortcuts={dock ? undefined : 'F'} onClick={onFold}>
          Fold
        </Button>
        <Button
          kind={sends ? 'side' : 'main'}
          size="l"
          display
          amount={opts.canCheck ? undefined : amount(fmt(opts.callAmount))}
          className={name('call')}
          data-action={opts.canCheck ? 'check' : opts.callIsAllIn ? 'allin' : 'call'}
          data-state={down(calls)}
          aria-keyshortcuts={dock ? undefined : 'C'}
          onClick={onCheckCall}
        >
          {opts.canCheck ? 'Check' : opts.callIsAllIn ? 'All-In' : 'Call'}
        </Button>
        {opts.canRaise ? (
          <Button
            ref={raiseRef}
            kind={sends ? 'main' : 'side'}
            size="l"
            display
            amount={shown ? amount(view.short ? `min ${fmt(opts.minTo)}` : fmt(view.total), dock ? 'raise-button-amount' : undefined) : undefined}
            className={`${name('raise')}${sends ? ' is-armed' : ''}`}
            data-action={dock && !chosen ? 'open-raise' : view.action}
            data-state={down(!!pending && pending !== 'fold' && !calls)}
            aria-expanded={dock ? chosen : undefined}
            aria-keyshortcuts={dock ? undefined : 'R'}
            onClick={onRaise}
          >
            {view.word}
          </Button>
        ) : (
          // Nobody may raise here: its place stays, so Call never stands where Raise stood.
          <Button kind="quiet" size="l" display disabled className="act-none">
            Raise
          </Button>
        )}
      </div>
    </>
  );
}
