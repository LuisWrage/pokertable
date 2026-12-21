import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import type { PlayerActionType, PublicSeatState, PublicTableState } from '../../types/protocol';
import { soundEngine } from '../../audio/soundEngine';
import { useBetDraft } from '../../hooks/useBetDraft';
import { getCoarseSliderStep, stepBetAmount } from '../../utils/betRounding';
import { isModalOpen } from '../../utils/modalOpen';
import { fmtAmount } from '../common/format';
import { buildPresets, clamp, computeActionOptions, isHandLive } from '../common/game';
import KyotoPrecisionSlider from './KyotoPrecisionSlider';
import PreActions from './PreActions';
import StagingBar from './StagingBar';

interface Props {
  state: PublicTableState;
  me: PublicSeatState;
  showBB: boolean;
  /**
   * The action column docked on the right edge (short wide windows, or wherever the floating console would lie
   * on a seat): Fold, Check / Call and Bet / Raise stacked, a compact amount row and fold-out quick sizes above.
   */
  column?: boolean;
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
export default function ActionConsole({ state, me, showBB, column = false }: Props) {
  const draft = useBetDraft();
  const opts = useMemo(() => computeActionOptions(state, me), [state, me]);
  const live = isHandLive(state);
  const inHand = live && (me.status === 'active' || me.status === 'allin') && me.hasCards;
  const bb = state.config.bigBlind;
  // Armed state, pre-action and the draft itself live in the shared action session (useBetDraft), so a rotation
  // or a resize across a layout boundary never resets them.
  const armed = draft?.raiseOpen ?? false;
  const setArmed = draft?.setRaiseOpen;
  const pre = draft?.pre ?? null;
  const [typed, setTyped] = useState<string | null>(null);
  // Column, short windows: the quick sizes swap in for the amount row on demand (the buttons below never move).
  const [quickOpen, setQuickOpen] = useState(false);
  const sliderRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setTyped(null);
    setQuickOpen(false);
  }, [state.handId, state.street, state.actionSeq]);

  const maxTo = Math.max(opts.minTo, opts.maxTo);
  const staged = draft?.draft ?? 0;
  const sliderValue = clamp(Math.round(draft?.raiseTotal ?? opts.minTo), opts.minTo, maxTo);

  const doFold = draft?.fold;
  const doCheckCall = draft?.checkCall;
  const doRaise = draft?.confirmRaise;

  // Keyboard shortcuts: F fold, C check/call, R arm/confirm raise, Enter confirm, Esc disarm + clear staged chips.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target) || isModalOpen()) return;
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
      } else if (k === 'enter' && (armed || staged > 0) && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        doRaise?.();
      } else if (k === 'escape') {
        setArmed?.(false);
        draft?.clear();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [opts, armed, staged, draft, setArmed, doFold, doCheckCall, doRaise]);

  const presets = useMemo(() => (opts.canRaise ? buildPresets(state, opts) : []), [state, opts]);

  if (!inHand) return null;

  if (!opts.isMyTurn) {
    // Nobody is on the clock any more (the last call closed the hand): nothing is left to choose in advance.
    if (state.activeSeatIndex === null && me.status !== 'allin') return null;
    return <PreActions pre={pre} onChange={(p) => draft?.setPre(p)} allIn={me.status === 'allin'} column={column} />;
  }

  const fmt = (v: number) => fmtAmount(v, bb, showBB);
  const setTotal = (v: number) => {
    draft?.setTotal(v);
    setArmed?.(true);
  };
  // Several presets can resolve to the same amount (e.g. 33% and 50% both = min bet): highlight only the first.
  const activePresetId = presets.find((p) => p.amount === sliderValue)?.id;
  const callWord = opts.canCheck ? 'Check' : opts.callIsAllIn ? 'All-In' : 'Call';
  const callAmt = opts.canCheck ? '' : fmt(opts.callAmount);
  const callAction: PlayerActionType = opts.canCheck ? 'check' : opts.callIsAllIn ? 'allin' : 'call';

  // BET / RAISE button mirrors the draft: a valid staged raise shows its total, a staged amount that is
  // not a raise yet shows the minimum it needs (pressing it pulses the stepper instead of sending).
  const view = draft?.raiseView;
  const raiseWord = view?.word ?? (opts.aggressiveKind === 'bet' ? 'Bet' : 'Raise');
  const raiseShort = view?.short ?? false;
  const raiseSub = raiseShort ? `min ${fmt(opts.minTo)}` : fmt(view?.total ?? sliderValue);
  const raiseAction: PlayerActionType = view?.action ?? opts.aggressiveKind;
  const tap = (fn: (() => unknown) | undefined, kind: 'action' | 'confirm' = 'action') => () => {
    if (draft && !draft.tapAllowed(kind)) return;
    fn?.();
  };

  if (column) {
    const step = getCoarseSliderStep(bb);
    const nudge = (dir: 1 | -1) => setTotal(stepBetAmount(sliderValue, dir, opts.minTo, maxTo, step, false));
    return (
      <div className={`kyoto-col ${quickOpen ? 'is-quick' : ''} ${opts.canRaise ? '' : 'is-plain'}`} role="group" aria-label="Aktionen" data-qa="action-column">
        {opts.canRaise && (
          <div className="kyoto-col-size">
            <div className="kyoto-col-presets" role="group" aria-label="Schnellwahl" data-qa="col-presets">
              {presets.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`kyoto-preset-btn ${p.id === activePresetId ? 'is-active' : ''}`}
                  data-preset={p.id}
                  aria-pressed={p.id === activePresetId}
                  onClick={() => {
                    soundEngine.play('uiSwitch');
                    setTotal(p.amount);
                    setQuickOpen(false);
                  }}
                >
                  {p.label}
                </button>
              ))}
              <button type="button" className="kyoto-preset-btn kyoto-col-quick-close" aria-label="Schnellwahl schließen" onClick={() => setQuickOpen(false)}>
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
            <div className="kyoto-col-slider">
              <KyotoPrecisionSlider
                ref={sliderRef}
                min={opts.minTo}
                max={maxTo}
                value={sliderValue}
                step={step}
                onChange={setTotal}
                valueText={(v) => `${opts.aggressiveKind === 'bet' ? 'Bet' : 'Raise auf'} ${fmt(v)}`}
              />
            </div>
            <button type="button" className="kyoto-col-more" aria-expanded={quickOpen} data-qa="col-more" onClick={() => setQuickOpen(true)}>
              Schnellwahl
            </button>
            <div className="kyoto-col-amount" role="group" aria-label="Betrag">
              <button type="button" className="kyoto-col-step" aria-label="Weniger" data-qa="col-minus" disabled={sliderValue <= opts.minTo} onClick={() => nudge(-1)}>
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
                  <path d="M6 12h12" />
                </svg>
              </button>
              <span className="kyoto-col-value tabular-nums" data-qa="col-amount" aria-live="polite">{fmt(sliderValue)}</span>
              <button type="button" className="kyoto-col-step" aria-label="Mehr" data-qa="col-plus" disabled={sliderValue >= maxTo} onClick={() => nudge(1)}>
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
                  <path d="M6 12h12M12 6v12" />
                </svg>
              </button>
            </div>
          </div>
        )}
        <button type="button" className="kyoto-btn kyoto-btn-fold" data-action="fold" title="Fold (F)" onClick={tap(doFold)}>
          Fold
        </button>
        <button type="button" className="kyoto-btn kyoto-btn-call" data-action={callAction} title="Check / Call (C)" onClick={tap(doCheckCall)}>
          {callWord}
          {callAmt && <span className="kyoto-btn-sub">{callAmt}</span>}
        </button>
        {opts.canRaise && (
          <button
            type="button"
            className={`kyoto-btn kyoto-btn-raise ${raiseShort ? 'is-short' : ''}`}
            data-action={raiseAction}
            title={`${raiseWord} (R, Enter)`}
            onClick={tap(doRaise)}
          >
            {raiseWord}
            <span className="kyoto-btn-sub">{raiseSub}</span>
          </button>
        )}
      </div>
    );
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
            <span className="kyoto-slider-bb">{(sliderValue / Math.max(1, bb)).toFixed(1).replace('.', ',')} BB</span>
          </div>
        </>
      )}
      {!opts.canRaise && <StagingBar variant="dock" />}
      <div className="kyoto-action-row">
        <button type="button" className="kyoto-btn kyoto-btn-fold" data-action="fold" title="Fold (F)" onClick={tap(doFold)}>
          Fold
        </button>
        <button type="button" className="kyoto-btn kyoto-btn-call" data-action={callAction} title="Check / Call (C)" onClick={tap(doCheckCall)}>
          {callWord}
          {callAmt && <span className="kyoto-btn-sub">{callAmt}</span>}
        </button>
        {opts.canRaise && (
          <button
            type="button"
            className={`kyoto-btn kyoto-btn-raise ${raiseShort ? 'is-short' : ''}`}
            data-action={raiseAction}
            title={`${raiseWord} (R, Enter)`}
            onClick={tap(doRaise)}
          >
            {raiseWord}
            <span className="kyoto-btn-sub">{raiseSub}</span>
          </button>
        )}
      </div>
    </motion.div>
  );
}
