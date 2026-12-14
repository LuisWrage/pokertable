import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ClientMessage, PlayerActionType, PublicSeatState, PublicTableState } from '../../types/protocol';
import { soundEngine } from '../../audio/soundEngine';
import { fmtAmount } from '../common/format';
import { buildPresets, clamp, computeActionOptions, isHandLive } from '../common/game';

interface Props {
  state: PublicTableState;
  me: PublicSeatState;
  showBB: boolean;
  send: (msg: ClientMessage) => void;
}

type PreAction = 'checkfold' | 'autocheck' | null;

function isTypingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return true;
  if (t instanceof HTMLInputElement) return t.type !== 'range' && t.type !== 'checkbox' && t.type !== 'button';
  return t.isContentEditable;
}

export default function ActionBar({ state, me, showBB, send }: Props) {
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

  // Keyboard shortcuts: F fold, C check/call, R arm/confirm raise.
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

  const fmt = (v: number) => fmtAmount(v, bb, showBB);
  const callLabel = opts.canCheck ? 'Check' : opts.callIsAllIn ? `All-In ${fmt(opts.callAmount)}` : `Call ${fmt(opts.callAmount)}`;
  const aggressiveLabel = opts.aggressiveKind === 'bet' ? 'Bet' : 'Raise';
  const clampedAmount = clamp(Math.round(amount), opts.minTo, Math.max(opts.minTo, opts.maxTo));

  if (!opts.isMyTurn) {
    const waiting = me.status === 'allin';
    return (
      <div className="action-bar is-waiting" role="group" aria-label="Vorab-Aktionen">
        <span className="action-hint">{waiting ? 'All-In — Karten werden aufgedeckt' : 'Nicht am Zug'}</span>
        {!waiting && (
          <div className="pre-actions">
            <button className={`action-btn btn-pre ${pre === 'checkfold' ? 'is-on' : ''}`} onClick={() => setPre(pre === 'checkfold' ? null : 'checkfold')}>
              Check / Fold
            </button>
            <button className={`action-btn btn-pre ${pre === 'autocheck' ? 'is-on' : ''}`} onClick={() => setPre(pre === 'autocheck' ? null : 'autocheck')}>
              Auto-Check
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="action-bar is-turn" role="group" aria-label="Aktionen">
      {opts.canRaise && (
        <div className={`raise-panel ${armed ? 'is-armed' : ''}`}>
          <div className="preset-row">
            {presets.map((p) => (
              <button
                key={p.id}
                className={`action-btn btn-preset ${clampedAmount === p.amount ? 'is-on' : ''}`}
                onClick={() => {
                  setAmount(p.amount);
                  setArmed(true);
                }}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="slider-row">
            <button className="action-btn btn-step" aria-label="Weniger" onClick={() => setAmount(clamp(clampedAmount - bb, opts.minTo, opts.maxTo))}>
              −
            </button>
            <input
              ref={sliderRef}
              className="amount-slider"
              type="range"
              min={opts.minTo}
              max={Math.max(opts.minTo, opts.maxTo)}
              step={1}
              value={clampedAmount}
              onChange={(e) => {
                setAmount(Number(e.target.value));
                setArmed(true);
              }}
              aria-label="Einsatzhöhe"
            />
            <button className="action-btn btn-step" aria-label="Mehr" onClick={() => setAmount(clamp(clampedAmount + bb, opts.minTo, opts.maxTo))}>
              +
            </button>
            <input
              className="field amount-input tabular-nums"
              type="number"
              min={opts.minTo}
              max={opts.maxTo}
              value={clampedAmount}
              onChange={(e) => setAmount(Number(e.target.value))}
              onBlur={() => setAmount(clampedAmount)}
              aria-label="Betrag"
            />
            <span className="amount-bb tabular-nums">{(clampedAmount / Math.max(1, bb)).toFixed(1)} BB</span>
          </div>
        </div>
      )}
      <div className="main-actions">
        <button className="action-btn btn-fold" onClick={() => doAction('fold')}>
          Fold <kbd>F</kbd>
        </button>
        <button className="action-btn btn-call" onClick={doCheckCall}>
          {callLabel} <kbd>C</kbd>
        </button>
        {opts.canRaise && (
          <button className="action-btn btn-raise" onClick={doRaise}>
            {clampedAmount >= opts.maxTo ? `All-In ${fmt(opts.maxTo)}` : `${aggressiveLabel} ${fmt(clampedAmount)}`} <kbd>R</kbd>
          </button>
        )}
      </div>
    </div>
  );
}
