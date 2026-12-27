import { useEffect, useMemo, useRef } from 'react';
import { motion } from 'framer-motion';
import type { PublicSeatState, PublicTableState } from '../../../shared/types/protocol';
import { useBetDraft } from '../../hooks/useBetDraft';
import { isTypingTarget, takesEnter } from '../../utils/typingTarget';
import { isModalOpen } from '../../utils/modalOpen';
import { fmtAmount } from '../../../shared/utils/format';
import { clamp, computeActionOptions, isHandLive } from '../common/game';
import { DUR, EASE } from '../ui/motion';
import ActionKeys from './ActionKeys';
import BetSizer from './BetSizer';
import MoreTime from './MoreTime';
import PreActions from './PreActions';

interface Props {
  state: PublicTableState;
  me: PublicSeatState;
  showBB: boolean;
  /** Only while the time reserve is offered. */
  onMoreTime?: () => void;
  /**
   * The buttons stand below each other at the right edge: phone on its side, tablet, or a window where the bar would
   * lie on a seat. Raise stands in the same corner in both.
   */
  column?: boolean;
}

/**
 * What the own turn is played with on a wide screen, straight on the floor: quick sizes, slider and amount, the time,
 * then Fold, Check / Call and Bet / Raise. Before the own turn two switches stand at the same place. The bet size is the
 * shared draft (useBetDraft): chips staged on the felt and these controls all read and write it.
 */
export default function ActionConsole({ state, me, showBB, onMoreTime, column = false }: Props) {
  const draft = useBetDraft();
  const opts = useMemo(() => computeActionOptions(state, me), [state, me]);
  const live = isHandLive(state);
  const inHand = live && (me.status === 'active' || me.status === 'allin') && me.hasCards;
  const bb = state.config.bigBlind;
  // Armed state, pre-action and the draft itself live in the shared action session (useBetDraft), so a rotation
  // or a resize across a layout boundary never resets them.
  const staged = draft?.draft ?? 0;
  /** Quick size, slider, field, minus, plus or chips on the cloth: an amount was touched in this turn. */
  const armed = (draft?.raiseOpen ?? false) || staged > 0;
  const setArmed = draft?.setRaiseOpen;
  const pre = draft?.pre ?? null;
  const sliderRef = useRef<HTMLDivElement | null>(null);

  const doFold = draft?.fold;
  const doCheckCall = draft?.checkCall;
  const doRaise = draft?.confirmRaise;

  // Keyboard shortcuts: F fold, C check/call, R arm/confirm raise, Enter confirm, Esc disarm + clear staged chips.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A key held down is one press: it must not open the raise and send it, or act for a turn that begins meanwhile.
      if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target) || isModalOpen()) return;
      const k = e.key.toLowerCase();
      if (!opts.isMyTurn) return;
      if (k === 'f') {
        e.preventDefault();
        doFold?.();
      } else if (k === 'c') {
        e.preventDefault();
        doCheckCall?.();
      } else if (k === 'r' && opts.canRaise) {
        e.preventDefault();
        if (armed) doRaise?.();
        else {
          setArmed?.(true);
          sliderRef.current?.focus();
        }
      } else if (k === 'enter' && armed && !takesEnter(e.target)) {
        e.preventDefault();
        doRaise?.();
      } else if (k === 'escape') {
        setArmed?.(false);
        draft?.clear();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [opts, armed, draft, setArmed, doFold, doCheckCall, doRaise]);

  if (!inHand || !draft) return null;

  if (!opts.isMyTurn) {
    // Nobody is on the clock any more (the last call closed the hand): nothing is left to choose in advance.
    if (state.activeSeatIndex === null && me.status !== 'allin') return null;
    return <PreActions pre={pre} onChange={draft.setPre} allIn={me.status === 'allin'} column={column} />;
  }

  const fmt = (v: number) => fmtAmount(v, bb, showBB);
  const arm = () => {
    if (!draft.raiseOpen) draft.setRaiseOpen(true);
  };
  const setTotal = (v: number) => {
    draft.setTotal(v);
    arm();
  };
  const tap = (fn: () => unknown, kind: 'action' | 'confirm' = 'action') => () => {
    if (draft.tapAllowed(kind)) fn();
  };
  // Only All-In is left: its button says so, there is nothing to choose.
  const sizes = opts.canRaise && opts.minTo < opts.maxTo;
  const controls = (
    <>
      {onMoreTime && <MoreTime onMoreTime={onMoreTime} />}
      {sizes && (
        <BetSizer
          key={draft.turnKey}
          place={column ? 'column' : 'console'}
          state={state}
          opts={opts}
          value={clamp(Math.round(draft.raiseTotal), opts.minTo, opts.maxTo)}
          chosen={armed && !draft.raiseView.short}
          fmt={fmt}
          onAmount={setTotal}
          onConfirm={draft.confirmRaise}
          sliderRef={sliderRef}
        />
      )}
      <ActionKeys
        state={state}
        opts={opts}
        view={draft.raiseView}
        chosen={armed}
        fmt={fmt}
        onFold={tap(draft.fold)}
        onCheckCall={tap(draft.checkCall)}
        onRaise={armed ? tap(draft.confirmRaise, 'confirm') : tap(arm)}
      />
    </>
  );

  if (column) {
    return (
      <div className={`kyoto-col${armed ? ' is-armed' : ''}`} role="group" aria-label="Aktionen" data-qa="action-column">
        {controls}
      </div>
    );
  }
  return (
    <motion.div
      className={`kyoto-action-dock${armed ? ' is-armed' : ''}`}
      role="group"
      aria-label="Aktionen"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: DUR.enter, ease: EASE.out }}
    >
      {controls}
    </motion.div>
  );
}
