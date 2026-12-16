import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import type { PlayerActionType, PublicSeatState, PublicTableState } from '../../types/protocol';
import { soundEngine } from '../../audio/soundEngine';
import { useBetDraft } from '../../hooks/useBetDraft';
import { getCoarseSliderStep } from '../../utils/betRounding';
import { fmtAmount } from '../common/format';
import { buildPresets, clamp, computeActionOptions, isHandLive } from '../common/game';
import KyotoPrecisionSlider from './KyotoPrecisionSlider';
import PreActions, { type PreAction } from './PreActions';
import StagingBar from './StagingBar';

interface Props {
  state: PublicTableState;
  me: PublicSeatState;
  showBB: boolean;
}

function isTypingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return true;
  if (t instanceof HTMLInputElement) return t.type !== 'range' && t.type !== 'checkbox' && t.type !== 'button';
  return t.isContentEditable;
}

/**
 * Bottom-right action area. Not hero's turn: slim pre-action toggles only. Hero's turn: the compact
 * Kyoto action dock. The bet size is the shared draft (useBetDraft): chips staged on the felt, the
 * "− Betrag +" bar, the precision slider, the presets and the BET / RAISE button all read and write it.
 */
export default function ActionConsole({ state, me, showBB }: Props) {
  const draft = useBetDraft();
  const opts = useMemo(() => computeActionOptions(state, me), [state, me]);
  const live = isHandLive(state);
  const inHand = live && (me.status === 'active' || me.status === 'allin') && me.hasCards;
  const bb = state.config.bigBlind;
  const [armed, setArmed] = useState(false);
  const [pre, setPre] = useState<PreAction>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const sliderRef = useRef<HTMLDivElement | null>(null);

  // Disarm when it becomes our turn / street changes (the draft resets itself in useBetDraft).
  useEffect(() => {
    setArmed(false);
    setTyped(null);
  }, [state.handId, state.street, state.actionSeq]);

  // Pre-actions are valid for one hand only.
  useEffect(() => {
    setPre(null);
  }, [state.handId]);

  const submit = draft?.submit;
  const doAction = useCallback(
    (action: PlayerActionType, amt?: number) => {
      if (!submit?.(action, amt)) return;
      setPre(null);
      setArmed(false);
    },
    [submit]
  );

  const maxTo = Math.max(opts.minTo, opts.maxTo);
  const staged = draft?.draft ?? 0;
  // Street total the console shows: the draft once anything is staged, otherwise the minimum raise.
  const effectiveTotal = staged > 0 ? (draft?.total ?? opts.minTo) : opts.minTo;
  const sliderValue = clamp(Math.round(effectiveTotal), opts.minTo, maxTo);
  const stagedRes = staged > 0 && draft ? draft.resolve(staged) : null;

  const doRaise = useCallback(() => {
    if (!opts.canRaise || !draft) return;
    if (draft.draft > 0) {
      const res = draft.commitAmount(draft.draft, { aggressiveOnly: true, from: null });
      if (res.status === 'valid' && res.actionType !== 'call') {
        setPre(null);
        setArmed(false);
      }
      return;
    }
    if (opts.minTo >= opts.maxTo) doAction('allin');
    else doAction(opts.aggressiveKind, opts.minTo);
  }, [opts, draft, doAction]);

  const doCheckCall = useCallback(() => {
    if (opts.canCheck) doAction('check');
    else if (opts.callIsAllIn) doAction('allin');
    else doAction('call');
  }, [opts, doAction]);

  // Fire queued pre-actions as soon as it is our turn.
  useEffect(() => {
    if (!opts.isMyTurn || !pre) return;
    if (pre === 'checkfold') {
      if (opts.canCheck) doAction('check');
      else doAction('fold');
    } else if (pre === 'autocheck') {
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

  // Keyboard shortcuts: F fold, C check/call, R arm/confirm raise, Enter confirm, Esc disarm + clear staged chips.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return;
      const k = e.key.toLowerCase();
      if (!opts.isMyTurn) return;
      if (k === 'f') {
        e.preventDefault();
        doAction('fold');
      } else if (k === 'c') {
        e.preventDefault();
        doCheckCall();
      } else if (k === 'r' && opts.canRaise) {
        e.preventDefault();
        if (armed) doRaise();
        else {
          setArmed(true);
          sliderRef.current?.focus();
        }
      } else if (k === 'enter' && (armed || staged > 0) && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        doRaise();
      } else if (k === 'escape') {
        setArmed(false);
        draft?.clear();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [opts, armed, staged, draft, doAction, doCheckCall, doRaise]);

  const presets = useMemo(() => (opts.canRaise ? buildPresets(state, opts) : []), [state, opts]);

  if (!inHand) return null;

  if (!opts.isMyTurn) {
    return <PreActions pre={pre} onChange={setPre} allIn={me.status === 'allin'} />;
  }

  const fmt = (v: number) => fmtAmount(v, bb, showBB);
  const setTotal = (v: number) => {
    draft?.setTotal(v);
    setArmed(true);
  };
  // Several presets can resolve to the same amount (e.g. 33% and 50% both = min bet): highlight only the first.
  const activePresetId = presets.find((p) => p.amount === sliderValue)?.id;
  const callWord = opts.canCheck ? 'Check' : opts.callIsAllIn ? 'All-In' : 'Call';
  const callAmt = opts.canCheck ? '' : fmt(opts.callAmount);
  const callAction: PlayerActionType = opts.canCheck ? 'check' : opts.callIsAllIn ? 'allin' : 'call';
  const aggressiveLabel = opts.aggressiveKind === 'bet' ? 'Bet' : 'Raise';

  // BET / RAISE button mirrors the draft: a valid staged raise shows its total, a staged amount that is
  // not a raise yet shows the minimum it needs (pressing it pulses the stepper instead of sending).
  let raiseWord: string = aggressiveLabel;
  let raiseSub = fmt(sliderValue);
  let raiseAction: PlayerActionType = opts.aggressiveKind;
  let raiseShort = false;
  if (stagedRes) {
    if (stagedRes.status === 'valid' && stagedRes.actionType === 'allin') {
      raiseWord = 'All-In';
      raiseSub = fmt(opts.maxTo);
      raiseAction = 'allin';
    } else if (stagedRes.status === 'valid' && stagedRes.actionType !== 'call') {
      raiseSub = fmt(stagedRes.targetTotal);
    } else {
      raiseSub = `min ${fmt(opts.minTo)}`;
      raiseShort = true;
    }
  } else if (sliderValue >= opts.maxTo) {
    raiseWord = 'All-In';
    raiseSub = fmt(opts.maxTo);
    raiseAction = 'allin';
  }

  return (
    <motion.div
      className={`kyoto-action-dock ${armed ? 'is-armed' : ''} ${opts.canRaise ? '' : 'is-plain'}`}
      role="group"
      aria-label="Aktionen"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
    >
      {opts.canRaise && (
        <>
          <div className="kyoto-presets">
            {presets.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`kyoto-preset-btn ${p.id === activePresetId ? 'is-active' : ''}`}
                onClick={() => {
                  soundEngine.play('uiSwitch');
                  setTotal(p.amount);
                }}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className={`kyoto-slider-row ${staged > 0 ? 'is-staging' : ''}`}>
            <KyotoPrecisionSlider
              ref={sliderRef}
              min={opts.minTo}
              max={maxTo}
              value={sliderValue}
              step={getCoarseSliderStep(bb)}
              onChange={setTotal}
              valueText={(v) => `${opts.aggressiveKind === 'bet' ? 'Bet' : 'Raise auf'} ${fmt(v)}`}
            />
            {/* Fixed slot (compact landscape): the amount field and the dock stepper swap without resizing the track. */}
            <span className="kyoto-slider-slot">
              <input
                className="kyoto-slider-val"
                type="number"
                min={opts.minTo}
                max={opts.maxTo}
                value={typed ?? sliderValue}
                onChange={(e) => {
                  setTyped(e.target.value);
                  const n = Number(e.target.value);
                  if (e.target.value !== '' && Number.isFinite(n)) setTotal(clamp(Math.round(n), opts.minTo, maxTo));
                }}
                onBlur={() => setTyped(null)}
                aria-label="Betrag"
              />
              <StagingBar variant="dock" />
            </span>
            <span className="kyoto-slider-bb">{(sliderValue / Math.max(1, bb)).toFixed(1)} BB</span>
          </div>
        </>
      )}
      {!opts.canRaise && <StagingBar variant="dock" />}
      <div className="kyoto-action-row">
        <button type="button" className="kyoto-btn kyoto-btn-fold" data-action="fold" title="Fold (F)" onClick={() => doAction('fold')}>
          Fold
        </button>
        <button type="button" className="kyoto-btn kyoto-btn-call" data-action={callAction} title="Check / Call (C)" onClick={doCheckCall}>
          {callWord}
          {callAmt && <span className="kyoto-btn-sub">{callAmt}</span>}
        </button>
        {opts.canRaise && (
          <button
            type="button"
            className={`kyoto-btn kyoto-btn-raise ${raiseShort ? 'is-short' : ''}`}
            data-action={raiseAction}
            title={`${raiseWord} (R, Enter)`}
            onClick={doRaise}
          >
            {raiseWord}
            <span className="kyoto-btn-sub">{raiseSub}</span>
          </button>
        )}
      </div>
    </motion.div>
  );
}
