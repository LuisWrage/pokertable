import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useIsPresent } from 'framer-motion';
import type { PublicSeatState, PublicTableState } from '../../../shared/types/protocol';
import { DUR, EASE_GLIDE } from '../../config/motion';
import { useBetDraft } from '../../hooks/useBetDraft';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { getCoarseSliderStep, stepBetAmount } from '../../utils/betRounding';
import { feel } from '../../utils/feel';
import { fmtAmount } from '../../../shared/utils/format';
import { buildPresets, clamp, computeActionOptions, isHandLive } from '../common/game';
import KyotoPrecisionSlider from '../hud/KyotoPrecisionSlider';
import MoreTime from '../hud/MoreTime';
import QuickSizes from '../hud/QuickSizes';
import GlideMark from '../ui/GlideMark';

interface Props {
  state: PublicTableState;
  me: PublicSeatState;
  showBB: boolean;
  /** Only while the time reserve is offered. */
  onMoreTime?: () => void;
}

/** --dur-lift and --ease-lift: the tray is as large as what it makes room for, so it travels with the table. */
const LIFT = { duration: 0.42, ease: [0.4, 0, 0.2, 1] } as const;

/** A long amount takes a smaller step of type, so it is never cut: the large one in the tray, then the one on a button. */
const trayType = (amount: string) => (amount.length >= 8 ? 'is-xlong' : amount.length >= 6 ? 'is-long' : amount.length === 5 ? 'is-mid' : '');
const buttonType = (amount: string) => (amount.length >= 13 ? 'is-long' : amount.length >= 11 ? 'is-mid' : '');

/**
 * One-thumb console at the bottom edge (portrait phone). Hero's turn: exactly three wide buttons (Fold red,
 * Check / Call blue, Bet / Raise orange). The first tap on Bet / Raise opens the amount tray behind and above the
 * buttons (amount, quick sizes, - slider +); the table steps up by its height, so nothing is covered. The orange
 * button then shows the live amount and stays where it is; a second tap sends it. Not the hero's turn: two
 * pre-action keys (Check / Fold, Auto-Check). One state fades into the next; what comes can be tapped at once.
 *
 * The amount, the open tray and the pre-action live in the shared action session (useBetDraft): turning the
 * phone hands exactly the same draft to the landscape column.
 */
export default function MobileActionDock({ state, me, showBB, onMoreTime }: Props) {
  const draft = useBetDraft();
  const opts = useMemo(() => computeActionOptions(state, me), [state, me]);
  const live = isHandLive(state);
  const inHand = live && (me.status === 'active' || me.status === 'allin') && me.hasCards;
  const bb = state.config.bigBlind;
  const fmt = (v: number) => fmtAmount(v, bb, showBB);
  const pre = draft?.pre ?? null;
  const raiseOpen = draft?.raiseOpen ?? false;
  const maxTo = Math.max(opts.minTo, opts.maxTo);
  const step = getCoarseSliderStep(bb);
  // Very short screens (CSS: max-height 600px) show one row; "Schnellwahl" swaps the quick sizes into it. Taller
  // screens show both rows and ignore this flag.
  const [presetsOpen, setPresetsOpen] = useState(false);
  useEffect(() => setPresetsOpen(false), [state.handId, state.actionSeq]);
  const raiseBtn = useRef<HTMLButtonElement>(null);

  const presets = useMemo(() => (opts.canRaise ? buildPresets(state, opts) : []), [state, opts]);

  let dock: ReactNode = null;
  if (inHand && draft && !opts.isMyTurn) {
    if (me.status === 'allin') {
      dock = (
        <DockState key="allin" className="m-dock--pre" role="status">
          <p className="m-dock-whisper">All-In. Karten werden aufgedeckt.</p>
        </DockState>
      );
    } else if (state.activeSeatIndex !== null) {
      // Without anybody on the clock (the last call closed the hand) nothing is left to choose in advance.
      dock = (
        <DockState key="pre" className="m-dock--pre" role="group" label="Vorab-Aktionen">
          {(['checkfold', 'autocheck'] as const).map((p) => (
            <button
              key={p}
              type="button"
              className={`m-pre ${pre === p ? 'is-on' : ''}`}
              data-pre={p}
              aria-pressed={pre === p}
              onClick={() => {
                feel('step');
                draft.setPre(pre === p ? null : p);
              }}
            >
              <span className="m-pre-led" aria-hidden />
              {p === 'checkfold' ? 'Check / Fold' : 'Auto-Check'}
            </button>
          ))}
        </DockState>
      );
    }
  } else if (inHand && draft) {
    const total = clamp(Math.round(draft.raiseTotal), opts.minTo, maxTo);
    const amount = fmt(total);
    const view = draft.raiseView;
    const raising = raiseOpen && opts.canRaise;
    const aggressiveLabel = opts.aggressiveKind === 'bet' ? 'Bet' : 'Raise';
    const callWord = opts.canCheck ? 'Check' : opts.callIsAllIn ? 'All-In' : 'Call';
    const callAmt = opts.canCheck ? '' : fmt(opts.callAmount);
    const raiseAmt = view.short ? `min ${fmt(opts.minTo)}` : fmt(view.total);
    const tap = (fn: () => unknown, kind: 'action' | 'confirm' = 'action') => () => {
      if (!draft.tapAllowed(kind)) return;
      fn();
    };
    const onRaise = () => {
      if (!opts.canRaise) return;
      if (!raiseOpen) {
        // Opening never sends: the confirm tap is held back for a moment (double tap, layout shift).
        feel('step');
        draft.setRaiseOpen(true);
        return;
      }
      draft.confirmRaise();
    };
    const closeRaise = () => {
      draft.setRaiseOpen(false);
      draft.clear();
      raiseBtn.current?.focus({ preventScroll: true });
    };
    const nudge = (dir: 1 | -1) => {
      feel('step');
      draft.setTotal(stepBetAmount(total, dir, opts.minTo, maxTo, step, false));
    };

    dock = (
      <DockState
        key="turn"
        className={`m-dock--turn ${raising ? 'is-raising' : ''} ${presetsOpen ? 'has-presets' : ''}`}
        role="group"
        label="Aktionen"
        qa="action-dock"
      >
        {onMoreTime && <MoreTime onMoreTime={onMoreTime} />}
        <AnimatePresence initial={false}>
          {raising && (
            <RaiseTray key="tray">
              <div className="m-raise-top">
                <span className={`m-raise-amount tabular-nums ${trayType(amount)}`} data-qa="raise-amount">{amount}</span>
                <div className={`m-raise-presets rail is-${presets.length}`} role="group" aria-label="Schnellwahl" data-qa="raise-presets">
                  {/* The amount as written: chips or BB change the width of the cells, not of the rail. */}
                  <GlideMark at={`${amount} ${presetsOpen}`} />
                  <QuickSizes
                    presets={presets}
                    value={total}
                    fmt={fmt}
                    buttonClass="m-preset"
                    onPick={(v) => {
                      draft.setTotal(v);
                      setPresetsOpen(false);
                    }}
                  />
                  <button type="button" className="m-raise-less" aria-label="Schnellwahl schließen" data-qa="raise-less" onClick={() => setPresetsOpen(false)}>
                    <Glyph d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
                  </button>
                </div>
                <button type="button" className="m-raise-close" aria-label="Betrag schließen" data-qa="raise-close" onClick={closeRaise}>
                  <Glyph d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
                </button>
              </div>
              <div className="m-raise-row">
                <button type="button" className="m-step" aria-label="Weniger" onClick={() => nudge(-1)} disabled={total <= opts.minTo}>
                  <Glyph d="M6 12h12" />
                </button>
                <div className="m-slider">
                  <KyotoPrecisionSlider
                    min={opts.minTo}
                    max={maxTo}
                    value={total}
                    step={step}
                    onChange={(v) => draft.setTotal(v)}
                    valueText={(v) => `${aggressiveLabel} ${fmt(v)}`}
                    label="Betrag"
                  />
                </div>
                <button type="button" className="m-step" aria-label="Mehr" onClick={() => nudge(1)} disabled={total >= maxTo}>
                  <Glyph d="M6 12h12M12 6v12" />
                </button>
                <button type="button" className="m-raise-more" aria-expanded={presetsOpen} data-qa="raise-more" onClick={() => setPresetsOpen(true)}>
                  Schnellwahl
                </button>
              </div>
            </RaiseTray>
          )}
        </AnimatePresence>
        <div className="m-actions">
          <button type="button" className="m-btn m-btn--fold" data-action="fold" onClick={tap(draft.fold)}>
            Fold
          </button>
          <button
            type="button"
            className="m-btn m-btn--call"
            data-action={opts.canCheck ? 'check' : opts.callIsAllIn ? 'allin' : 'call'}
            onClick={tap(draft.checkCall)}
          >
            {callWord}
            {callAmt && <span className={`m-btn-amt tabular-nums ${buttonType(callAmt)}`}>{callAmt}</span>}
          </button>
          {opts.canRaise && (
            <button
              ref={raiseBtn}
              type="button"
              className={`m-btn m-btn--raise ${raiseOpen ? 'is-armed' : ''} ${raiseOpen && view.short ? 'is-short' : ''}`}
              data-action={raiseOpen ? view.action : 'open-raise'}
              aria-expanded={raiseOpen}
              onClick={tap(onRaise, raiseOpen ? 'confirm' : 'action')}
            >
              {raiseOpen ? view.word : aggressiveLabel}
              {raiseOpen && <span className={`m-btn-amt tabular-nums ${buttonType(raiseAmt)}`} data-qa="raise-button-amount">{raiseAmt}</span>}
            </button>
          )}
        </div>
      </DockState>
    );
  }

  return (
    <div className="m-dock-slot">
      <AnimatePresence initial={false}>{dock}</AnimatePresence>
    </div>
  );
}

/** One state of the dock. A state that goes lies behind the one that comes and takes neither taps nor the focus. */
function DockState({ className, role, label, qa, children }: { className: string; role: 'group' | 'status'; label?: string; qa?: string; children: ReactNode }) {
  const present = useIsPresent();
  return (
    <motion.div
      className={`m-dock ${className} ${present ? '' : 'is-leaving'}`}
      role={role}
      aria-label={label}
      data-qa={present ? qa : undefined}
      inert={!present}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: DUR.leave, ease: EASE_GLIDE } }}
      transition={{ duration: DUR.fast, ease: EASE_GLIDE }}
    >
      {children}
    </motion.div>
  );
}

/**
 * The amount tray comes from below the screen and goes back there. `.m-tray` carries the face and the way, `.m-raise`
 * inside is the part above the buttons: the table makes room for its height (useStageLift).
 */
function RaiseTray({ children }: { children: ReactNode }) {
  const present = useIsPresent();
  const still = useReducedMotion();
  const away = still ? { opacity: 0 } : { transform: 'translateY(100%)' };
  return (
    <motion.div
      className="m-tray"
      inert={!present}
      initial={away}
      animate={still ? { opacity: 1 } : { transform: 'translateY(0%)' }}
      exit={{ ...away, transition: { duration: still ? DUR.still : DUR.leave, ease: EASE_GLIDE } }}
      transition={still ? { duration: DUR.still } : LIFT}
    >
      <div className="m-raise" data-qa="raise-drawer">
        {children}
      </div>
    </motion.div>
  );
}

function Glyph({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}
