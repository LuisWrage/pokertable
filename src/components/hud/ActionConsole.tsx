import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import type { ClientMessage, PlayerActionType, PublicSeatState, PublicTableState } from '../../types/protocol';
import { soundEngine } from '../../audio/soundEngine';
import { fmtAmount } from '../common/format';
import { buildPresets, clamp, computeActionOptions, isHandLive } from '../common/game';
import BetSlider from './BetSlider';
import PreActions, { type PreAction } from './PreActions';

interface Props {
  state: PublicTableState;
  me: PublicSeatState;
  showBB: boolean;
  send: (msg: ClientMessage) => void;
}

function isTypingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return true;
  if (t instanceof HTMLInputElement) return t.type !== 'range' && t.type !== 'checkbox' && t.type !== 'button';
  return t.isContentEditable;
}

/**
 * Bottom-right action area. Not hero's turn: slim pre-action toggles only. Hero's turn: the tactile
 * console. All behaviour (hotkeys, presets, idempotency, pre-actions, turn ping) mirrors the legacy ActionBar.
 */
export default function ActionConsole({ state, me, showBB, send }: Props) {
  const opts = useMemo(() => computeActionOptions(state, me), [state, me]);
  const live = isHandLive(state);
  const inHand = live && (me.status === 'active' || me.status === 'allin') && me.hasCards;
  const bb = state.config.bigBlind;
  const [amount, setAmount] = useState(opts.minTo);
  const [armed, setArmed] = useState(false);
  const [pre, setPre] = useState<PreAction>(null);
  const sliderRef = useRef<HTMLInputElement | null>(null);
  const firedRef = useRef<{ key: string; at: number }>({ key: '', at: 0 });

  // Reset raise amount when it becomes our turn / street changes.
  useEffect(() => {
    setAmount(clamp(opts.minTo, opts.minTo, Math.max(opts.minTo, opts.maxTo)));
    setArmed(false);
  }, [opts.minTo, opts.maxTo, state.handId, state.street, state.actionSeq]);

  // Pre-actions are valid for one hand only.
  useEffect(() => {
    setPre(null);
  }, [state.handId]);

  const doAction = useCallback(
    (action: PlayerActionType, amt?: number) => {
      const key = `${state.handId}:${state.actionSeq}`;
      const nowTs = Date.now();
      if (firedRef.current.key === key && nowTs - firedRef.current.at < 700) return;
      firedRef.current = { key, at: nowTs };
      soundEngine.unlock();
      if (action === 'fold') soundEngine.play('foldSlide');
      else if (action === 'check') soundEngine.play('checkKnock');
      else soundEngine.play('chipBet');
      send({
        type: 'game:action',
        handId: state.handId,
        actionSeq: state.actionSeq,
        action,
        ...(amt !== undefined ? { amount: amt } : {}),
      });
      setPre(null);
      setArmed(false);
    },
    [send, state.handId, state.actionSeq]
  );

  const doRaise = useCallback(() => {
    if (!opts.canRaise) return;
    const amt = clamp(Math.round(amount), opts.minTo, opts.maxTo);
    if (amt >= opts.maxTo) doAction('allin');
    else doAction(opts.aggressiveKind, amt);
  }, [amount, opts, doAction]);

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
      soundEngine.play('turnPing');
    }
  }, [opts.isMyTurn, state.handId, state.actionSeq]);

  // Keyboard shortcuts: F fold, C check/call, R arm/confirm raise, Enter confirm, Esc disarm.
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
      } else if (k === 'enter' && armed) {
        e.preventDefault();
        doRaise();
      } else if (k === 'escape') {
        setArmed(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [opts, armed, doAction, doCheckCall, doRaise]);

  const presets = useMemo(() => (opts.canRaise ? buildPresets(state, opts) : []), [state, opts]);

  if (!inHand) return null;

  if (!opts.isMyTurn) {
    return <PreActions pre={pre} onChange={setPre} allIn={me.status === 'allin'} />;
  }

  const fmt = (v: number) => fmtAmount(v, bb, showBB);
  const maxTo = Math.max(opts.minTo, opts.maxTo);
  const clampedAmount = clamp(Math.round(amount), opts.minTo, maxTo);
  // Several presets can resolve to the same amount (e.g. 33% and 50% both = min bet): highlight only the first.
  const activePresetId = presets.find((p) => p.amount === clampedAmount)?.id;
  const isAllInRaise = clampedAmount >= opts.maxTo;
  const callWord = opts.canCheck ? 'Check' : opts.callIsAllIn ? 'All-In' : 'Call';
  const callAmt = opts.canCheck ? '' : fmt(opts.callAmount);
  const callAction: PlayerActionType = opts.canCheck ? 'check' : opts.callIsAllIn ? 'allin' : 'call';
  const aggressiveLabel = opts.aggressiveKind === 'bet' ? 'Bet' : 'Raise';
  const raiseAction: PlayerActionType = isAllInRaise ? 'allin' : opts.aggressiveKind;

  return (
    <motion.div
      className={`hud-console ${armed ? 'is-armed' : ''} ${opts.canRaise ? '' : 'is-plain'}`}
      role="group"
      aria-label="Aktionen"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
    >
      {opts.canRaise && (
        <>
          <div className="hud-presets">
            {presets.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`hud-key tabular-nums ${p.id === activePresetId ? 'is-on' : ''}`}
                onClick={() => {
                  setAmount(p.amount);
                  setArmed(true);
                }}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="hud-slider-row">
            <button
              type="button"
              className="hud-key hud-step"
              aria-label="Weniger"
              onClick={() => setAmount(clamp(clampedAmount - bb, opts.minTo, opts.maxTo))}
            >
              −
            </button>
            <BetSlider ref={sliderRef} min={opts.minTo} max={maxTo} value={clampedAmount} onChange={(v) => { setAmount(v); setArmed(true); }} />
            <button
              type="button"
              className="hud-key hud-step"
              aria-label="Mehr"
              onClick={() => setAmount(clamp(clampedAmount + bb, opts.minTo, opts.maxTo))}
            >
              +
            </button>
            <input
              className="hud-amount tabular-nums"
              type="number"
              min={opts.minTo}
              max={opts.maxTo}
              value={clampedAmount}
              onChange={(e) => setAmount(Number(e.target.value))}
              onBlur={() => setAmount(clampedAmount)}
              aria-label="Betrag"
            />
            <span className="hud-amount-bb tabular-nums">{(clampedAmount / Math.max(1, bb)).toFixed(1)} BB</span>
          </div>
        </>
      )}
      <div className="hud-actions">
        <button type="button" className="hud-act hud-act--fold" data-action="fold" onClick={() => doAction('fold')}>
          <span className="hud-act-label">Fold</span>
          <span className="hud-keycap" aria-hidden="true">F</span>
        </button>
        <button type="button" className="hud-act hud-act--call" data-action={callAction} onClick={doCheckCall}>
          <span className="hud-act-label">
            {callWord}
            {callAmt && <span className="tabular-nums"> {callAmt}</span>}
          </span>
          <span className="hud-keycap" aria-hidden="true">C</span>
        </button>
        {opts.canRaise && (
          <button
            type="button"
            className={`hud-act ${isAllInRaise ? 'hud-act--allin' : 'hud-act--raise'}`}
            data-action={raiseAction}
            onClick={doRaise}
          >
            <span className="hud-act-label">
              {isAllInRaise ? 'All-In' : aggressiveLabel}
              <span className="tabular-nums"> {fmt(isAllInRaise ? opts.maxTo : clampedAmount)}</span>
            </span>
            <span className="hud-keycap" aria-hidden="true">R</span>
          </button>
        )}
      </div>
    </motion.div>
  );
}
