import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { useReducedMotion } from 'framer-motion';
import type { ClientMessage, PlayerActionType, PublicSeatState, PublicTableState } from '../types/protocol';
import { soundEngine } from '../audio/soundEngine';
import { computeActionOptions, type ActionOptions } from '../components/common/game';
import { actionCase } from '../components/common/format';
import { betResolutionText, resolveDraggedBetAction, type DraggedBetResolution } from '../utils/betRounding';
import { baseBettingDenom } from '../utils/chipBreakdown';

/**
 * One source of truth for the hero's bet size: `draft` (= the spec's draftBetAmount / stagedBetAmount).
 *
 * `draft` is the number of chips the hero ADDS this street (0..stack): the staged chip pile on the felt,
 * the "− Betrag +" stepper and the chip clicks all edit it directly. The slider, the presets, the amount
 * field and the BET / RAISE button speak in street totals ("raise to", like the server): they convert
 * through `total = currentBet + draft` / `setTotal(total)` here and nowhere else.
 */

/** Committed chips glide onto the betting position (andon glide curve). */
export const COMMIT_GLIDE_MS = 220;
/** A sent action that the server has not echoed after this long stops holding its chips. */
const COMMIT_TIMEOUT_MS = 1500;
const NOTICE_MS = 2600;

/** Stage-% point. */
export interface StagePt {
  x: number;
  y: number;
}

/** Chips the hero just committed: shown gliding to the bet spot until the server echo replaces them. */
export interface PendingCommit {
  id: number;
  /** `${handId}:${actionSeq}` at send time (stale once the server state moves on). */
  key: string;
  /** Chips added by the action. */
  amount: number;
  /** Hero's street total after the action (what the bet pile will show). */
  total: number;
  /** Glide start (stage %); null = the staged pile. */
  from: StagePt | null;
}

/** Read by the chip-flight choreography: skip the stack -> bet flight for this seat's echoed action. */
export interface OwnGlide {
  seatIndex: number;
  at: number;
  ms: number;
}

export interface BetNotice {
  key: number;
  text: string;
}

export interface CommitOptions {
  from?: StagePt | null;
  /** BET / RAISE button: an exact call amount is not a raise, so it is treated as below the min-raise. */
  aggressiveOnly?: boolean;
}

export interface BetDraftApi {
  turnKey: string;
  /** Hero is on the clock, has chips and no action is in flight: staging is live. */
  enabled: boolean;
  heroSeatIndex: number | null;
  heroStack: number;
  currentBet: number;
  bigBlind: number;
  opts: ActionOptions;
  draft: number;
  /** currentBet + draft. */
  total: number;
  /** Denomination the − / + stepper moves by (last clicked chip column). */
  stepDenom: number;
  /** Increments on every below-minimum attempt (one stepper pulse). */
  pulseKey: number;
  /** In-flight commit of the current turn (null once the server state moved on or it timed out). */
  commit: PendingCommit | null;
  notice: BetNotice | null;
  fmt: (n: number) => string;
  resolve: (amount: number) => DraggedBetResolution;
  setDraft: (amount: number) => void;
  setTotal: (total: number) => void;
  addChip: (denom: number) => void;
  stepBy: (dir: 1 | -1) => void;
  clear: () => void;
  /** Idempotent game:action send (same handId/actionSeq is sent once per 700ms). */
  submit: (action: PlayerActionType, amount?: number) => boolean;
  /** Validate + send a staged / dragged amount; below the minimum it stays staged and the stepper pulses. */
  commitAmount: (amount: number, o?: CommitOptions) => DraggedBetResolution;
  ownGlideRef: MutableRefObject<OwnGlide | null>;
}

const BetDraftContext = createContext<BetDraftApi | null>(null);
export const BetDraftProvider = BetDraftContext.Provider;

export function useBetDraft(): BetDraftApi | null {
  return useContext(BetDraftContext);
}

interface Params {
  state: PublicTableState | null;
  me: PublicSeatState | null;
  send: (msg: ClientMessage) => void;
  fmt: (n: number) => string;
}

export function useBetDraftController({ state, me, send, fmt }: Params): BetDraftApi {
  const reduce = useReducedMotion() ?? false;
  const opts = useMemo(() => (state ? computeActionOptions(state, me) : computeActionOptions({} as PublicTableState, null)), [state, me]);
  const handId = state?.handId ?? '';
  const actionSeq = state?.actionSeq ?? 0;
  const turnKey = `${handId}:${actionSeq}`;
  const heroStack = me?.stack ?? 0;
  const currentBet = me?.currentBet ?? 0;
  const highBet = state?.currentHighBet ?? 0;
  const minRaiseTo = state?.minRaiseTo ?? 0;
  const bigBlind = state?.config.bigBlind ?? 0;
  const baseDenom = baseBettingDenom(bigBlind);

  const [rawDraft, setRawDraft] = useState(0);
  const [stepDenom, setStepDenom] = useState<number>(baseDenom);
  const [pulseKey, setPulseKey] = useState(0);
  const [commitState, setCommit] = useState<PendingCommit | null>(null);
  const [notice, setNotice] = useState<BetNotice | null>(null);
  const firedRef = useRef<{ key: string; at: number }>({ key: '', at: 0 });
  const ownGlideRef = useRef<OwnGlide | null>(null);
  const idRef = useRef(1);
  const noticeTimer = useRef<number | null>(null);
  const commitTimer = useRef<number | null>(null);

  const commit = commitState && commitState.key === turnKey ? commitState : null;
  const enabled = opts.isMyTurn && heroStack > 0 && !commit;
  const draft = enabled ? Math.max(0, Math.min(heroStack, rawDraft)) : 0;

  // A new turn / street / hand starts from an empty staging area.
  useEffect(() => {
    setRawDraft(0);
    setStepDenom(baseDenom);
  }, [turnKey, opts.isMyTurn, baseDenom]);

  useEffect(
    () => () => {
      if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
      if (commitTimer.current !== null) window.clearTimeout(commitTimer.current);
    },
    [],
  );

  const resolve = useCallback(
    (amount: number) => resolveDraggedBetAction({ amount, currentBet, currentHighBet: highBet, minRaiseTo, heroStack }),
    [currentBet, highBet, minRaiseTo, heroStack],
  );

  const setDraft = useCallback((amount: number) => setRawDraft(Math.max(0, Math.min(heroStack, Math.round(amount)))), [heroStack]);
  const setTotal = useCallback((total: number) => setDraft(total - currentBet), [setDraft, currentBet]);
  const clear = useCallback(() => setRawDraft(0), []);

  const addChip = useCallback(
    (denom: number) => {
      setRawDraft((d) => Math.max(0, Math.min(heroStack, d + denom)));
      setStepDenom(denom);
      soundEngine.unlock();
      soundEngine.play('chipSingle', { gain: 0.8 }); // staging click (the real action's chip sound plays on the server echo)
    },
    [heroStack],
  );

  const stepBy = useCallback(
    (dir: 1 | -1) => setRawDraft((d) => Math.max(0, Math.min(heroStack, d + dir * stepDenom))),
    [heroStack, stepDenom],
  );

  const submit = useCallback(
    (action: PlayerActionType, amount?: number) => {
      if (!state) return false;
      const key = `${state.handId}:${state.actionSeq}`;
      const nowTs = Date.now();
      if (firedRef.current.key === key && nowTs - firedRef.current.at < 700) return false;
      firedRef.current = { key, at: nowTs };
      // The action sound plays once when the server echoes the action (useSeatActionEvents),
      // in sync with the hanko stamp and chip slide, so it is not played here as well.
      soundEngine.unlock();
      send({
        type: 'game:action',
        handId: state.handId,
        actionSeq: state.actionSeq,
        action,
        ...(amount !== undefined ? { amount } : {}),
      });
      return true;
    },
    [send, state],
  );

  const showNotice = useCallback((text: string) => {
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    setNotice({ key: idRef.current++, text });
    noticeTimer.current = window.setTimeout(() => {
      noticeTimer.current = null;
      setNotice(null);
    }, NOTICE_MS);
  }, []);

  const commitAmount = useCallback(
    (amount: number, o: CommitOptions = {}) => {
      const res = resolve(amount);
      const notARaise = o.aggressiveOnly && res.status === 'valid' && res.actionType === 'call';
      if (res.status === 'below_min' || notARaise) {
        setRawDraft(res.amount);
        setPulseKey((k) => k + 1);
        let hint = betResolutionText(res, fmt).hint;
        if (notARaise) {
          const word = opts.minTo >= opts.maxTo ? 'All-In' : opts.aggressiveKind === 'bet' ? 'Bet' : 'Raise';
          hint = `Min. ${word} ${fmt(opts.minTo)}`;
        }
        showNotice(`${actionCase(hint)} – weitere Chips ziehen`);
        return res;
      }
      const sent =
        res.actionType === 'allin'
          ? submit('allin')
          : res.actionType === 'call'
            ? submit('call')
            : submit(res.actionType, res.targetTotal);
      if (sent && me) {
        const next: PendingCommit = { id: idRef.current++, key: turnKey, amount: res.amount, total: res.targetTotal, from: o.from ?? null };
        ownGlideRef.current = { seatIndex: me.seatIndex, at: performance.now(), ms: reduce ? 0 : COMMIT_GLIDE_MS };
        setCommit(next);
        setRawDraft(0);
        if (commitTimer.current !== null) window.clearTimeout(commitTimer.current);
        commitTimer.current = window.setTimeout(() => {
          commitTimer.current = null;
          setCommit((c) => (c && c.id === next.id ? null : c));
        }, COMMIT_TIMEOUT_MS);
      }
      return res;
    },
    [resolve, fmt, opts, showNotice, submit, me, turnKey, reduce],
  );

  return useMemo<BetDraftApi>(
    () => ({
      turnKey,
      enabled,
      heroSeatIndex: me?.seatIndex ?? null,
      heroStack,
      currentBet,
      bigBlind,
      opts,
      draft,
      total: currentBet + draft,
      stepDenom,
      pulseKey,
      commit,
      notice,
      fmt,
      resolve,
      setDraft,
      setTotal,
      addChip,
      stepBy,
      clear,
      submit,
      commitAmount,
      ownGlideRef,
    }),
    [turnKey, enabled, me, heroStack, currentBet, bigBlind, opts, draft, stepDenom, pulseKey, commit, notice, fmt, resolve, setDraft, setTotal, addChip, stepBy, clear, submit, commitAmount],
  );
}
