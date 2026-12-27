import { useMemo, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { PublicSeatState, PublicTableState } from '../../../shared/types/protocol';
import { useBetDraft } from '../../hooks/useBetDraft';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { fmtAmount } from '../../../shared/utils/format';
import { clamp, computeActionOptions, isHandLive } from '../common/game';
import ActionKeys from '../hud/ActionKeys';
import BetSizer from '../hud/BetSizer';
import MoreTime from '../hud/MoreTime';
import PreActions from '../hud/PreActions';
import { DUR, EASE } from '../ui/motion';

/** The row comes once the own stool has left its place (s, --dur-lift). */
const STOOL_GONE = 0.24;

interface Props {
  state: PublicTableState;
  me: PublicSeatState;
  showBB: boolean;
  /** Only while the time reserve is offered. */
  onMoreTime?: () => void;
}

/**
 * One-thumb console at the bottom edge (portrait phone). Hero's turn: Fold, Check / Call and Bet / Raise side by side,
 * the time above them. The first tap on Bet / Raise opens the amount controls above the buttons; the table steps back by
 * their height (useStageLift), so nothing is covered. The button then shows the live amount and stays where it is; a
 * second tap sends it. Not the hero's turn: two switches for later at the same place.
 *
 * The amount, the open drawer and the pre-action live in the shared action session (useBetDraft): turning the
 * phone hands exactly the same draft to the landscape column.
 */
export default function MobileActionDock({ state, me, showBB, onMoreTime }: Props) {
  const draft = useBetDraft();
  const opts = useMemo(() => computeActionOptions(state, me), [state, me]);
  const live = isHandLive(state);
  const inHand = live && (me.status === 'active' || me.status === 'allin') && me.hasCards;
  const raiseBtn = useRef<HTMLButtonElement>(null);
  const calm = useReducedMotion();

  if (!inHand || !draft) return null;

  if (!opts.isMyTurn) {
    // Nobody is on the clock any more (the last call closed the hand): nothing is left to choose in advance.
    if (state.activeSeatIndex === null && me.status !== 'allin') return null;
    return <PreActions dock pre={draft.pre} onChange={draft.setPre} allIn={me.status === 'allin'} />;
  }

  const { raiseOpen } = draft;
  const fmt = (v: number) => fmtAmount(v, state.config.bigBlind, showBB);
  const tap = (fn: () => unknown, kind: 'action' | 'confirm' = 'action') => () => {
    if (draft.tapAllowed(kind)) fn();
  };
  const closeRaise = () => {
    draft.setRaiseOpen(false);
    draft.clear();
    raiseBtn.current?.focus({ preventScroll: true });
  };

  return (
    <div className={`m-dock m-dock--turn${raiseOpen ? ' is-raising' : ''}`} role="group" aria-label="Aktionen" tabIndex={-1} data-own-keys data-qa="action-dock">
      <div className="m-dock-over">
        {onMoreTime && <MoreTime onMoreTime={onMoreTime} />}
        {/* Only All-In is left: its button says so, there is nothing to choose. */}
        <AnimatePresence>
          {raiseOpen && opts.canRaise && opts.minTo < opts.maxTo && (
            <motion.div
              key={draft.turnKey}
              className="m-raise-slot"
              initial={{ opacity: 0, y: calm ? 0 : 12 }}
              animate={{ opacity: 1, y: 0, transition: calm ? { duration: DUR.calm } : { duration: DUR.enter, ease: EASE.out, delay: STOOL_GONE } }}
              exit={{ opacity: 0, y: calm ? 0 : 8, transition: { duration: calm ? DUR.calm : DUR.leave, ease: EASE.in } }}
            >
              <BetSizer
                place="dock"
                state={state}
                opts={opts}
                value={clamp(Math.round(draft.raiseTotal), opts.minTo, opts.maxTo)}
                chosen={draft.draft > 0 || !!draft.commit}
                fmt={fmt}
                onAmount={draft.setTotal}
                onConfirm={draft.confirmRaise}
                onClose={closeRaise}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <ActionKeys
        dock
        state={state}
        opts={opts}
        view={draft.raiseView}
        chosen={raiseOpen}
        pending={draft.pending}
        fmt={fmt}
        raiseRef={raiseBtn}
        onFold={tap(draft.fold)}
        onCheckCall={tap(draft.checkCall)}
        // Opening never sends: the confirm tap is held back for a moment (double tap, layout shift).
        onRaise={raiseOpen ? tap(draft.confirmRaise, 'confirm') : tap(() => draft.setRaiseOpen(true))}
      />
    </div>
  );
}
