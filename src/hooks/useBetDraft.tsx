import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { useReducedMotion } from './useReducedMotion';
import type { ClientMessage, PlayerActionType, PublicSeatState, PublicTableState } from '../../shared/types/protocol';
import { soundEngine } from '../audio/soundEngine';
import { feel } from '../utils/feel';
import { computeActionOptions, type ActionOptions } from '../components/common/game';
import { clamp } from '../components/common/game';
import { TAP_GUARD_MS, boundsNotice, raiseButtonView, tooFewNotice, type PreAction, type RaiseButtonView } from '../utils/actionSession';
import { resolveDraggedBetAction, type DraggedBetResolution } from '../utils/betRounding';
import { addChips, baseBettingDenom, countChips, stackKinds, tableChips, withoutChips, type ChipCount, type ChipDenomination } from '../utils/chipBreakdown';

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
  chips: ChipCount;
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
  /** The very chips that were staged or dragged: they stay the same on the bet spot and in the pot. */
  amount: number;
  chips: ChipCount;
}

interface BetNotice {
  key: number;
  text: string;
}

interface CommitOptions {
  from?: StagePt | null;
  /** Dragged chips that are not the staged pile (a single chip off the stack). */
  chips?: ChipCount;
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
  /** The chips of the draft: the ones that were clicked, or the amount counted out in the table's values. */
  draftChips: ChipCount;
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

  // ---- one action session above every layout (portrait dock, landscape column, desktop console) ----
  /** The raise controls are open / armed (phone: the amount drawer; desktop: the armed dock). */
  raiseOpen: boolean;
  setRaiseOpen: (open: boolean) => void;
  /** Street total the raise controls show: the draft once chips are staged, otherwise the minimum raise. */
  raiseTotal: number;
  /** What the Bet / Raise button says and sends for the current draft. */
  raiseView: RaiseButtonView;
  /** Queued pre-action of this hand (Check / Fold, Auto-Check). */
  pre: PreAction;
  setPre: (p: PreAction) => void;
  fold: () => boolean;
  /** A fold was sent and the table has not answered yet; over after a while, then the cards go back to the player. */
  foldPending: boolean;
  /** The same for any action: the own clock no longer presses. */
  decided: boolean;
  checkCall: () => boolean;
  /** Send the draft as bet / raise / all-in (below the minimum: stays staged, the stepper pulses). */
  confirmRaise: () => boolean;
  /**
   * False for a short moment after the action buttons appeared or moved (own turn began, layout changed, the
   * raise drawer opened): a tap that was aimed at the old screen never lands on a fresh button.
   */
  tapAllowed: (kind?: 'action' | 'confirm') => boolean;
  /** The layout changed (rotation, resize across a breakpoint): hold taps briefly and cancel open gestures. */
  layoutChanged: () => void;
  /** Bumped on every layout change: open drag / pointer gestures end without an action. */
  gestureEpoch: number;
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
  const reduce = useReducedMotion();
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

  const [rawDraft, setRawDraftState] = useState(0);
  /** Chips picked one by one on the felt; null once the amount came from the slider, a preset or the keyboard. */
  const [picked, setPicked] = useState<ChipCount | null>(null);
  const setRawDraft = useCallback((amount: number, chips: ChipCount | null = null) => {
    setRawDraftState(amount);
    setPicked(chips);
  }, []);
  const [stepDenom, setStepDenom] = useState<number>(baseDenom);
  const [pulseKey, setPulseKey] = useState(0);
  const [commitState, setCommit] = useState<PendingCommit | null>(null);
  /** The action that was sent last, and the decision point it belongs to. */
  const [sent, setSent] = useState<{ key: string; action: PlayerActionType } | null>(null);
  const [notice, setNotice] = useState<BetNotice | null>(null);
  const [raiseOpen, setRaiseOpenState] = useState(false);
  // Queued for one hand only. The hand is part of the value: a reset in an effect would come too late, because the
  // same render that deals the next hand can already put the hero on the clock.
  const [queued, setQueued] = useState<{ handId: string; action: PreAction }>({ handId: '', action: null });
  const pre = queued.handId === handId ? queued.action : null;
  const setPre = useCallback((action: PreAction) => setQueued({ handId, action }), [handId]);
  const [gestureEpoch, setGestureEpoch] = useState(0);
  const guardRef = useRef<{ action: number; confirm: number }>({ action: 0, confirm: 0 });
  /** Counted from the frame after the one that shows the open drawer: in a page that stalls nobody has seen it before. */
  const holdConfirm = useCallback((ms: number) => {
    guardRef.current.confirm = Infinity;
    requestAnimationFrame(() => requestAnimationFrame(() => { guardRef.current.confirm = performance.now() + ms; }));
  }, []);
  const firedRef = useRef<{ key: string; at: number }>({ key: '', at: 0 });
  const ownGlideRef = useRef<OwnGlide | null>(null);
  const idRef = useRef(1);
  const noticeTimer = useRef<number | null>(null);
  const commitTimer = useRef<number | null>(null);

  const commit = commitState && commitState.key === turnKey ? commitState : null;
  const decided = sent?.key === turnKey;
  const foldPending = decided && sent.action === 'fold';
  const enabled = opts.isMyTurn && heroStack > 0 && !commit;
  const draft = enabled ? Math.max(0, Math.min(heroStack, rawDraft)) : 0;
  const smallBlind = state?.config.smallBlind ?? 0;
  const kinds = useMemo(() => stackKinds(tableChips(smallBlind, bigBlind), heroStack, 4), [smallBlind, bigBlind, heroStack]);
  const draftChips = useMemo(() => (draft > 0 && picked && draft === rawDraft ? picked : countChips(draft, kinds)), [draft, picked, rawDraft, kinds]);

  // A new decision point (turn / street / hand) starts from a fresh draft. Nothing else resets it: not a resize,
  // not the BB switch, not a server snapshot that repeats the same hand and action number.
  useEffect(() => {
    setRawDraft(0);
    setStepDenom(baseDenom);
    setRaiseOpenState(false);
  }, [turnKey, opts.isMyTurn, baseDenom, setRawDraft]);

  // The action buttons appear with the own turn: a tap that started before must not hit them.
  useEffect(() => {
    if (opts.isMyTurn) guardRef.current.action = performance.now() + TAP_GUARD_MS;
  }, [turnKey, opts.isMyTurn]);

  // Turn ping once per own decision point (never again after a rotation).
  const pinged = useRef('');
  // How the table is found when the page opens is heard, not felt.
  const found = useRef(state);
  found.current ??= state;
  useEffect(() => {
    if (!opts.isMyTurn || pinged.current === turnKey) return;
    pinged.current = turnKey;
    soundEngine.play('turnChime');
    // A decision made in advance answers for itself.
    const answered = pre === 'checkfold' || (pre === 'autocheck' && opts.canCheck);
    if (!answered && state !== found.current) feel('turn');
  }, [opts.isMyTurn, opts.canCheck, pre, turnKey, state]);

  useEffect(
    () => () => {
      if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
      if (commitTimer.current !== null) window.clearTimeout(commitTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (!sent) return;
    const timer = window.setTimeout(() => setSent(null), COMMIT_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [sent]);

  const resolve = useCallback(
    (amount: number) => resolveDraggedBetAction({ amount, currentBet, currentHighBet: highBet, minRaiseTo, heroStack }),
    [currentBet, highBet, minRaiseTo, heroStack],
  );

  const setDraft = useCallback((amount: number) => setRawDraft(Math.max(0, Math.min(heroStack, Math.round(amount)))), [heroStack, setRawDraft]);
  const setTotal = useCallback((total: number) => setDraft(total - currentBet), [setDraft, currentBet]);
  const clear = useCallback(() => setRawDraft(0), [setRawDraft]);

  const moveBy = useCallback(
    (denom: number, dir: 1 | -1) => {
      const to = Math.max(0, Math.min(heroStack, draft + dir * denom));
      const chip: ChipCount = { [denom as ChipDenomination]: 1 };
      const whole = Math.abs(to - draft) === denom && (dir > 0 || !!draftChips[denom as ChipDenomination]);
      setRawDraft(to, whole ? (dir > 0 ? addChips(draftChips, chip) : withoutChips(draftChips, chip)) : null);
    },
    [heroStack, draft, draftChips, setRawDraft],
  );

  const addChip = useCallback(
    (denom: number) => {
      moveBy(denom, 1);
      setStepDenom(denom);
      soundEngine.unlock();
      feel('step');
      soundEngine.play('chipSingle', { gain: 0.8 }); // staging click (the real action's chip sound plays on the server echo)
    },
    [moveBy],
  );

  const stepBy = useCallback(
    (dir: 1 | -1) => {
      feel('step');
      moveBy(stepDenom, dir);
    },
    [moveBy, stepDenom],
  );

  const submit = useCallback(
    (action: PlayerActionType, amount?: number) => {
      if (!state) return false;
      const key = `${state.handId}:${state.actionSeq}`;
      const nowTs = performance.now();
      if (firedRef.current.key === key && nowTs - firedRef.current.at < 700) return false;
      firedRef.current = { key, at: nowTs };
      // The action sound plays once when the server echoes the action (useSeatActionEvents),
      // in sync with the hanko stamp and chip slide, so it is not played here as well.
      soundEngine.unlock();
      feel(action === 'bet' ? 'raise' : action);
      setSent({ key, action });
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
    feel('no');
    setNotice({ key: idRef.current++, text });
    noticeTimer.current = window.setTimeout(() => {
      noticeTimer.current = null;
      setNotice(null);
    }, NOTICE_MS);
  }, []);

  const commitAmount = useCallback(
    (amount: number, o: CommitOptions = {}) => {
      const res = resolve(amount);
      const chips = res.amount === draft ? draftChips : o.chips ?? countChips(res.amount, kinds);
      const notARaise = o.aggressiveOnly && res.status === 'valid' && res.actionType === 'call';
      if (res.status === 'below_min' || notARaise) {
        setRawDraft(res.amount, chips);
        setPulseKey((k) => k + 1);
        showNotice(
          notARaise
            ? tooFewNotice(opts.minTo >= opts.maxTo ? 'allin' : opts.aggressiveKind, fmt(opts.minTo))
            : tooFewNotice(res.actionType, fmt(res.actionType === 'call' ? res.minValidAmount : res.minTotal)),
        );
        return res;
      }
      const sent =
        res.actionType === 'allin'
          ? submit('allin')
          : res.actionType === 'call'
            ? submit('call')
            : submit(res.actionType, res.targetTotal);
      if (sent && me) {
        const next: PendingCommit = { id: idRef.current++, key: turnKey, amount: res.amount, chips, total: res.targetTotal, from: o.from ?? null };
        ownGlideRef.current = { seatIndex: me.seatIndex, at: performance.now(), ms: reduce ? 0 : COMMIT_GLIDE_MS, amount: res.amount, chips };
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
    [resolve, fmt, opts, showNotice, submit, me, turnKey, reduce, draft, draftChips, kinds, setRawDraft],
  );

  // ---- shared actions ----
  const maxTo = Math.max(opts.minTo, opts.maxTo);
  const raiseTotal = draft > 0 ? Math.min(currentBet + draft, maxTo) : opts.minTo;
  const raiseView = useMemo(
    () => raiseButtonView({ opts, draft, total: currentBet + draft, resolution: draft > 0 ? resolve(draft) : null }),
    [opts, draft, currentBet, resolve],
  );

  const setRaiseOpen = useCallback((open: boolean) => {
    if (open) holdConfirm(TAP_GUARD_MS);
    setRaiseOpenState(open);
  }, [holdConfirm]);

  const act = useCallback(
    (action: PlayerActionType, amount?: number) => {
      if (!submit(action, amount)) return false;
      setPre(null);
      setRaiseOpenState(false);
      return true;
    },
    [submit, setPre],
  );
  const fold = useCallback(() => act('fold'), [act]);
  const checkCall = useCallback(
    () => (opts.canCheck ? act('check') : opts.callIsAllIn ? act('allin') : act('call')),
    [opts.canCheck, opts.callIsAllIn, act],
  );
  const confirmRaise = useCallback(() => {
    if (!opts.canRaise || !opts.isMyTurn) return false;
    if (draft > 0) {
      const res = commitAmount(draft, { aggressiveOnly: true, from: null });
      const ok = res.status === 'valid' && res.actionType !== 'call';
      if (ok) {
        setPre(null);
        setRaiseOpenState(false);
      }
      return ok;
    }
    return opts.minTo >= opts.maxTo ? act('allin') : act(opts.aggressiveKind, opts.minTo);
  }, [opts, draft, commitAmount, act, setPre]);

  // Queued pre-actions fire as soon as it is the hero's turn (no tap involved, so no tap guard).
  useEffect(() => {
    if (!opts.isMyTurn || !pre) return;
    if (pre === 'checkfold') act(opts.canCheck ? 'check' : 'fold');
    else if (pre === 'autocheck') {
      if (opts.canCheck) act('check');
      else setPre(null);
    }
  }, [opts.isMyTurn, opts.canCheck, pre, act, setPre]);

  // The limits changed inside the same decision point (stack or minimum moved): bring the draft back inside
  // them, say so, and let the player confirm again on purpose.
  const boundsRef = useRef<{ key: string; minTo: number; maxTo: number }>({ key: '', minTo: 0, maxTo: 0 });
  useEffect(() => {
    const prev = boundsRef.current;
    boundsRef.current = { key: turnKey, minTo: opts.minTo, maxTo: opts.maxTo };
    if (prev.key !== turnKey || !enabled || rawDraft <= 0) return;
    if (prev.minTo === opts.minTo && prev.maxTo === opts.maxTo) return;
    const total = currentBet + rawDraft;
    const text = boundsNotice(total, opts, fmt);
    if (!text) return;
    setRawDraft(Math.max(0, clamp(total, opts.minTo, Math.max(opts.minTo, opts.maxTo)) - currentBet));
    holdConfirm(TAP_GUARD_MS * 2);
    setRaiseOpenState(true);
    showNotice(text);
  }, [turnKey, opts, enabled, rawDraft, setRawDraft, currentBet, fmt, showNotice, holdConfirm]);

  const tapAllowed = useCallback((kind: 'action' | 'confirm' = 'action') => {
    const now = performance.now();
    return now >= guardRef.current.action && (kind === 'action' || now >= guardRef.current.confirm);
  }, []);
  const layoutChanged = useCallback(() => {
    guardRef.current.action = performance.now() + TAP_GUARD_MS;
    setGestureEpoch((n) => n + 1);
  }, []);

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
      draftChips,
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
      raiseOpen,
      setRaiseOpen,
      raiseTotal,
      raiseView,
      pre,
      setPre,
      fold,
      foldPending,
      decided,
      checkCall,
      confirmRaise,
      tapAllowed,
      layoutChanged,
      gestureEpoch,
    }),
    [turnKey, enabled, me, heroStack, currentBet, bigBlind, opts, draft, draftChips, stepDenom, pulseKey, commit, notice, fmt, resolve, setDraft, setTotal, addChip, stepBy, clear, submit, commitAmount,
      raiseOpen, setRaiseOpen, raiseTotal, raiseView, pre, setPre, fold, foldPending, decided, checkCall, confirmRaise, tapAllowed, layoutChanged, gestureEpoch],
  );
}
