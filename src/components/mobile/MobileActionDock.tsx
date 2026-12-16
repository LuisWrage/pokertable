import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { PlayerActionType, PublicSeatState, PublicTableState } from '../../types/protocol';
import { soundEngine } from '../../audio/soundEngine';
import { useBetDraft } from '../../hooks/useBetDraft';
import { getCoarseSliderStep, stepBetAmount } from '../../utils/betRounding';
import { fmtAmount } from '../common/format';
import { buildPresets, clamp, computeActionOptions, isHandLive } from '../common/game';
import KyotoPrecisionSlider from '../hud/KyotoPrecisionSlider';
import type { PreAction } from '../hud/PreActions';

interface Props {
  state: PublicTableState;
  me: PublicSeatState;
  showBB: boolean;
}

const EASE = [0.22, 1, 0.36, 1] as const;

/**
 * One-thumb console at the bottom edge (portrait phone). Hero's turn: exactly three wide 50px buttons
 * (Fold, Check / Call, Bet / Raise). The first tap on Bet / Raise slides the raise drawer up over the buttons
 * (presets, - slider +, amount); the orange button then shows the live amount and a second tap sends it.
 * Not the hero's turn: one slim pre-action row (Check / Fold, Auto-Check).
 */
export default function MobileActionDock({ state, me, showBB }: Props) {
  const draft = useBetDraft();
  const submit = draft?.submit;
  const opts = useMemo(() => computeActionOptions(state, me), [state, me]);
  const live = isHandLive(state);
  const inHand = live && (me.status === 'active' || me.status === 'allin') && me.hasCards;
  const bb = state.config.bigBlind;
  const fmt = (v: number) => fmtAmount(v, bb, showBB);
  const [pre, setPre] = useState<PreAction>(null);
  const [raiseOpen, setRaiseOpen] = useState(false);
  const maxTo = Math.max(opts.minTo, opts.maxTo);
  const [value, setValue] = useState(opts.minTo);
  const step = getCoarseSliderStep(bb);

  // New turn / street: close the drawer and start again at the minimum raise.
  useEffect(() => {
    setRaiseOpen(false);
    setValue(opts.minTo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.handId, state.street, state.actionSeq]);
  useEffect(() => setPre(null), [state.handId]);

  const doAction = useCallback(
    (action: PlayerActionType, amt?: number) => {
      if (!submit?.(action, amt)) return;
      setPre(null);
      setRaiseOpen(false);
    },
    [submit],
  );

  const doCheckCall = useCallback(() => {
    if (opts.canCheck) doAction('check');
    else if (opts.callIsAllIn) doAction('allin');
    else doAction('call');
  }, [opts, doAction]);

  // Queued pre-actions fire as soon as it is the hero's turn.
  useEffect(() => {
    if (!opts.isMyTurn || !pre) return;
    if (pre === 'checkfold') doAction(opts.canCheck ? 'check' : 'fold');
    else if (pre === 'autocheck') {
      if (opts.canCheck) doAction('check');
      else setPre(null);
    }
  }, [opts.isMyTurn, opts.canCheck, pre, doAction]);

  // Turn ping once per own turn.
  const pinged = useRef('');
  useEffect(() => {
    if (!opts.isMyTurn) return;
    const key = `${state.handId}:${state.actionSeq}`;
    if (pinged.current !== key) {
      pinged.current = key;
      soundEngine.play('turnChime');
    }
  }, [opts.isMyTurn, state.handId, state.actionSeq]);

  const presets = useMemo(() => (opts.canRaise ? buildPresets(state, opts) : []), [state, opts]);

  if (!inHand) return null;

  if (!opts.isMyTurn) {
    if (me.status === 'allin') {
      return (
        <div className="m-dock m-dock--pre" role="status">
          <p className="m-dock-whisper">All-In — Karten werden aufgedeckt</p>
        </div>
      );
    }
    return (
      <div className="m-dock m-dock--pre" role="group" aria-label="Vorab-Aktionen">
        {(['checkfold', 'autocheck'] as const).map((p) => (
          <button
            key={p}
            type="button"
            className={`m-pre ${pre === p ? 'is-on' : ''}`}
            aria-pressed={pre === p}
            onClick={() => setPre(pre === p ? null : p)}
          >
            <span className="m-pre-led" aria-hidden />
            {p === 'checkfold' ? 'Check / Fold' : 'Auto-Check'}
          </button>
        ))}
      </div>
    );
  }

  const total = clamp(Math.round(value), opts.minTo, maxTo);
  const isAllIn = total >= opts.maxTo;
  const aggressiveLabel = opts.aggressiveKind === 'bet' ? 'Bet' : 'Raise';
  const callWord = opts.canCheck ? 'Check' : opts.callIsAllIn ? 'All-In' : 'Call';
  const callAmt = opts.canCheck ? '' : fmt(opts.callAmount);
  const activePreset = presets.find((p) => p.amount === total)?.id;

  const onRaise = () => {
    if (!opts.canRaise) return;
    if (!raiseOpen) {
      setValue(opts.minTo);
      setRaiseOpen(true);
      return;
    }
    if (isAllIn) doAction('allin');
    else doAction(opts.aggressiveKind, total);
  };
  const nudge = (dir: 1 | -1) => setValue((v) => stepBetAmount(v, dir, opts.minTo, maxTo, step, false));

  return (
    <div className={`m-dock m-dock--turn ${raiseOpen ? 'is-raising' : ''}`} role="group" aria-label="Aktionen">
      <AnimatePresence>
        {raiseOpen && opts.canRaise && (
          <motion.div
            key="raise"
            className="m-raise"
            data-qa="raise-drawer"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16, transition: { duration: 0.14 } }}
            transition={{ duration: 0.22, ease: EASE }}
          >
            <div className="m-raise-presets" role="group" aria-label="Schnellwahl">
              {presets.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`m-preset ${p.id === activePreset ? 'is-active' : ''}`}
                  onClick={() => {
                    soundEngine.play('uiSwitch');
                    setValue(p.amount);
                  }}
                >
                  {p.label}
                </button>
              ))}
              <button type="button" className="m-raise-close" aria-label="Raise schließen" onClick={() => setRaiseOpen(false)}>
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
            <div className="m-raise-row">
              <button type="button" className="m-step" aria-label="Weniger" onClick={() => nudge(-1)} disabled={total <= opts.minTo}>
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
                  <path d="M6 12h12" />
                </svg>
              </button>
              <div className="m-slider">
                <KyotoPrecisionSlider
                  min={opts.minTo}
                  max={maxTo}
                  value={total}
                  step={step}
                  onChange={setValue}
                  valueText={(v) => `${aggressiveLabel} ${fmt(v)}`}
                  label="Betrag"
                />
              </div>
              <button type="button" className="m-step" aria-label="Mehr" onClick={() => nudge(1)} disabled={total >= maxTo}>
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
                  <path d="M6 12h12M12 6v12" />
                </svg>
              </button>
              <span className="m-raise-amount tabular-nums" data-qa="raise-amount">{fmt(total)}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <div className="m-actions">
        <button type="button" className="m-btn m-btn--fold" data-action="fold" onClick={() => doAction('fold')}>
          Fold
        </button>
        <button type="button" className="m-btn m-btn--call" data-action={opts.canCheck ? 'check' : opts.callIsAllIn ? 'allin' : 'call'} onClick={doCheckCall}>
          {callWord}
          {callAmt && <span className="m-btn-amt tabular-nums">{callAmt}</span>}
        </button>
        {opts.canRaise && (
          <button
            type="button"
            className={`m-btn m-btn--raise ${raiseOpen ? 'is-armed' : ''}`}
            data-action={raiseOpen ? (isAllIn ? 'allin' : opts.aggressiveKind) : 'open-raise'}
            onClick={onRaise}
          >
            {raiseOpen ? (isAllIn ? 'All-In' : aggressiveLabel) : aggressiveLabel}
            {raiseOpen && <span className="m-btn-amt tabular-nums">{fmt(isAllIn ? opts.maxTo : total)}</span>}
          </button>
        )}
      </div>
    </div>
  );
}
