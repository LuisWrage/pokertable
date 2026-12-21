import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { soundEngine, type PokerSoundName } from '../audio/soundEngine';
import type { PublicSeatState, PublicTableState } from '../types/protocol';

/**
 * Client-side table choreography events, derived by diffing two consecutive public state
 * snapshots (the server only sends whole states, never discrete action events).
 *
 * - check / call / bet / raise / allin / fold: one per seat action
 * - blind: forced blind posted at the start of a hand (chip slide only, no stamp, no sound)
 * - collect: a seat's street bet sweeping into the centre pot (street change or hand end)
 * - win: pot share sliding to a winner's stack
 * - return: the unmatched top of an all-in flying back from the pot to its owner when betting closed (never a win)
 *
 * The server collapses the action that closes a betting round into the same broadcast as the
 * street change (bets reset to 0, an active seat's label is cleared), so that closing action is
 * inferred from the seat that was on the clock in the previous snapshot.
 */
export type SeatActionKind = 'blind' | 'check' | 'call' | 'bet' | 'raise' | 'allin' | 'fold' | 'collect' | 'win' | 'return';

export interface SeatActionEvent {
  /** Unique, monotonically increasing per client. */
  id: number;
  kind: SeatActionKind;
  seatIndex: number;
  playerId: string;
  /**
   * Chips moved by this event: the added bet for blind/call/bet/raise, the whole stack pushed for
   * allin, the street bet swept for collect, the pot share for win, 0 for check/fold.
   */
  amount: number;
  /** Seat stack before the action (all-in column breakdown). */
  stackBefore: number;
  /** Seconds after the state arrived at which this event's motion starts. */
  delay: number;
  /** The action closed the street / hand in the same snapshot (its label is already cleared). */
  closing?: boolean;
  /** Signed server result. Older snapshots may lack it. */
  net?: number;
  /** win only: the pot was decided at a showdown (hands were scored), not by everyone else folding. */
  showdown?: boolean;
  handId?: string;
  roomCode?: string;
}

/** Motion timings (seconds). Easing and durations follow the Kyoto andon spec. */
export const MOTION = {
  callSlide: 0.26,
  betPush: 0.24,
  allinColumnStagger: 0.035,
  collect: 0.34,
  collectStagger: 0.03,
  toWinner: 0.42,
  /** Small breath between the closing chip slide and the sweep into the pot. */
  settle: 0.06,
} as const;

/** Max number of all-in columns (matches buildPlayerStackChips). */
const ALLIN_COLUMNS = 3;

type Draft = Omit<SeatActionEvent, 'id'>;

function labelNumber(label: string): number {
  const m = /(\d+)/.exec(label);
  return m && m[1] ? Number(m[1]) : 0;
}

function classifyLabel(label: string): Exclude<SeatActionKind, 'collect' | 'win' | 'return'> | null {
  if (label.startsWith('Check')) return 'check';
  if (label.startsWith('Call')) return 'call';
  if (label.startsWith('Bet')) return 'bet';
  if (label.startsWith('Raise')) return 'raise';
  if (label.startsWith('All-In')) return 'allin';
  if (label.startsWith('Fold')) return 'fold';
  if (label.startsWith('SB') || label.startsWith('BB')) return 'blind';
  return null;
}

/** Time (s) the chip slide of an action takes, so the street sweep can wait for it. */
export function slideSeconds(ev: Pick<SeatActionEvent, 'kind' | 'stackBefore'>): number {
  if (ev.kind === 'call' || ev.kind === 'blind') return MOTION.callSlide;
  if (ev.kind === 'bet' || ev.kind === 'raise') return MOTION.betPush;
  if (ev.kind === 'allin') return MOTION.betPush + (ALLIN_COLUMNS - 1) * MOTION.allinColumnStagger;
  return 0;
}

function actionOf(p: PublicSeatState, n: PublicSeatState, prev: PublicTableState, next: PublicTableState): Draft | null {
  const base = { seatIndex: n.seatIndex, playerId: n.playerId, stackBefore: p.stack, delay: 0 };
  const label = n.lastActionLabel ?? '';
  const labelChanged = label !== '' && label !== (p.lastActionLabel ?? '');
  const wasOnClock = prev.activeSeatIndex === p.seatIndex;
  const turnMoved = next.actionSeq !== prev.actionSeq && (next.activeSeatIndex !== p.seatIndex || next.street !== prev.street);

  if (n.status === 'folded' && p.status !== 'folded') return { ...base, kind: 'fold', amount: 0 };

  if (labelChanged) {
    const kind = classifyLabel(label);
    if (kind === 'check' || kind === 'fold') return { ...base, kind, amount: 0 };
    if (kind === 'call') return { ...base, kind, amount: Math.min(p.stack, labelNumber(label)) };
    if (kind === 'bet' || kind === 'raise') return { ...base, kind, amount: Math.max(0, labelNumber(label) - p.currentBet) };
    if (kind === 'allin') return { ...base, kind, amount: p.stack };
    // Blind labels only appear on a new hand (handled by the caller). Hand names / "Gewinnt" are no
    // actions: they replace the label of a river closer, so fall through to the inference below.
  }

  // Closing action of a betting round (or a repeated identical label, e.g. two "Call 20" in a row).
  if (wasOnClock && turnMoved && n.status !== 'folded') {
    const toCall = Math.max(0, prev.currentHighBet - p.currentBet);
    if (toCall <= 0) return { ...base, kind: 'check', amount: 0 };
    const pay = Math.min(toCall, p.stack);
    return { ...base, kind: pay >= p.stack ? 'allin' : 'call', amount: pay };
  }
  return null;
}

/** Pure diff of two public snapshots into choreography events (ids assigned by the caller). */
export function diffSeatActions(prev: PublicTableState | null, next: PublicTableState): Draft[] {
  if (!prev || prev.roomCode !== next.roomCode) return [];
  const out: Draft[] = [];
  const sameHand = prev.handId === next.handId;

  if (!sameHand) {
    // New hand: blinds slide from the stack into the betting zone.
    for (const n of next.seats) {
      if (!n || n.currentBet <= 0) continue;
      out.push({ kind: 'blind', seatIndex: n.seatIndex, playerId: n.playerId, amount: n.currentBet, stackBefore: n.stack + n.currentBet, delay: 0 });
    }
    return out;
  }

  // 1) Per-seat actions.
  const finalBet = new Map<number, number>();
  let slideEnd = 0;
  for (const n of next.seats) {
    if (!n) continue;
    const p = prev.seats[n.seatIndex];
    if (!p || p.playerId !== n.playerId) continue;
    const ev = actionOf(p, n, prev, next);
    finalBet.set(n.seatIndex, p.currentBet + (ev ? ev.amount : 0));
    if (!ev) continue;
    out.push(ev);
    slideEnd = Math.max(slideEnd, slideSeconds(ev));
  }

  // 2) Street change / hand end: every street bet sweeps into the centre pot.
  const betsCleared = next.seats.every((s) => !s || s.currentBet === 0);
  const streetChanged = prev.street !== next.street;
  const handEnded = next.lastHandLog?.handId === next.handId && next.lastHandLog.handId !== prev.lastHandLog?.handId;
  // Bets only ever clear when a betting round closes. The staged showdown (utils/showdownStages.ts) shows that
  // moment one view before the street label changes, so cleared bets alone close the round as well.
  const hadBets = prev.seats.some((s) => !!s && s.currentBet > 0) || out.some((ev) => ev.amount > 0);
  const roundClosed = streetChanged || handEnded || (betsCleared && hadBets && next.activeSeatIndex === null);
  if (roundClosed) for (const ev of out) ev.closing = true;
  let collectEnd = 0;
  if (betsCleared && roundClosed) {
    const start = slideEnd > 0 ? slideEnd + MOTION.settle : 0;
    let i = 0;
    for (const p of prev.seats) {
      if (!p) continue;
      const amount = finalBet.get(p.seatIndex) ?? p.currentBet;
      if (amount <= 0) continue;
      const delay = start + i * MOTION.collectStagger;
      out.push({ kind: 'collect', seatIndex: p.seatIndex, playerId: p.playerId, amount, stackBefore: p.stack, delay });
      collectEnd = delay + MOTION.collect;
      i++;
    }
    if (i === 0) collectEnd = start;
  }

  // 3) Betting closed with an all-in not fully called: the unmatched top flies back once, right after the sweep.
  let returnEnd = 0;
  const ret = next.uncalledReturn;
  if (ret && ret.handId === next.handId && prev.uncalledReturn?.handId !== next.handId && ret.amount > 0) {
    const seat = next.seats[ret.seatIndex];
    if (seat && seat.playerId === ret.playerId) {
      const delay = collectEnd > 0 ? collectEnd + MOTION.settle : slideEnd > 0 ? slideEnd + MOTION.settle : 0.1;
      out.push({ kind: 'return', seatIndex: ret.seatIndex, playerId: ret.playerId, amount: ret.amount, delay,
        stackBefore: Math.max(0, seat.stack - ret.amount), handId: next.handId, roomCode: next.roomCode });
      returnEnd = delay + MOTION.toWinner;
    }
  }

  // 4) Hand result: pot shares slide to the winners' stacks.
  if (handEnded && next.lastHandLog) {
    const delay = returnEnd > 0 ? returnEnd + MOTION.settle
      : collectEnd > 0 ? collectEnd + MOTION.settle : slideEnd > 0 ? slideEnd + MOTION.settle : 0.1;
    const prizes = new Map<string, number>();
    for (const { playerId, amount } of next.lastHandLog.winners) {
      if (amount > 0) prizes.set(playerId, (prizes.get(playerId) ?? 0) + amount);
    }
    const showdown = next.lastHandLog.winners.some((w) => !!w.handName);
    for (const [playerId, amount] of prizes) {
      const seat = next.seats.find((s) => s !== null && s.playerId === playerId);
      if (!seat) continue;
      out.push({ kind: 'win', seatIndex: seat.seatIndex, playerId, amount, delay,
        stackBefore: Math.max(0, seat.stack - amount), net: next.lastHandLog.winnerNet?.[playerId],
        handId: next.handId, roomCode: next.roomCode, showdown });
    }
  }
  return out;
}

/**
 * The cue for one seat event. Calls up to one big blind sound like a single chip; the hero's own fold is
 * voiced by the 3D fold throw (cardFold), so only opponents' folds play here, as a soft card slide.
 */
export function seatActionSound(
  ev: Pick<SeatActionEvent, 'kind' | 'amount' | 'playerId'>,
  bigBlind: number,
  heroPlayerId: string | null,
): { name: PokerSoundName; gain?: number } | null {
  switch (ev.kind) {
    case 'check':
      return { name: 'checkTap' };
    case 'call':
      return { name: bigBlind > 0 && ev.amount <= bigBlind ? 'chipSingle' : 'chipBet' };
    case 'bet':
      return { name: 'chipBet' };
    case 'raise':
      return { name: 'chipRaise' };
    case 'allin':
      return { name: 'chipAllIn' };
    case 'fold':
      return heroPlayerId !== null && ev.playerId === heroPlayerId ? null : { name: 'cardDeal', gain: 0.7 };
    case 'win':
      return { name: 'chipPotWin' };
    case 'return':
      return { name: 'chipBet', gain: 0.6 };
    default:
      return null;
  }
}

/** The hero's own win chime lands just after the chip cascade starts. */
const WIN_HERO_LAG_MS = 80;

/** The knock animation lifts first; the wood hit lands ~40ms in. */
const CHECK_SOUND_LEAD_S = 0.04;

/** How long an event stays in the live list (longest consumer: the 2.2s win bloom). */
const EVENT_TTL_MS = 3200;

// Layout effects run before paint, so a held bet pile never flashes its new amount for a frame.
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export interface SeatActionEvents {
  /** Events still playing (expire after a few seconds). */
  events: SeatActionEvent[];
  /** Latest stamped action (check/call/bet/raise/allin) per player id; never expires within a hand. */
  lastStamp: Record<string, number>;
}

/**
 * Emits each derived event once (keyed by an increasing id) and plays its sound once via the
 * shared soundEngine, timed to the event's motion start. Sounds for seat actions and the pot win
 * live here only; RoomShell keeps deal/flip sounds. The hero's fold is voiced by FoldThrow.
 */
export function useSeatActionEvents(
  state: PublicTableState,
  opts: { sound?: boolean; heroPlayerId?: string | null } = {},
): SeatActionEvents {
  const sound = opts.sound ?? true;
  const heroRef = useRef<string | null>(null);
  heroRef.current = opts.heroPlayerId ?? null;
  const prevRef = useRef<PublicTableState | null>(null);
  const idRef = useRef(1);
  const timers = useRef<number[]>([]);
  const [events, setEvents] = useState<SeatActionEvent[]>([]);
  const [lastStamp, setLastStamp] = useState<Record<string, number>>({});

  useEffect(
    () => () => {
      for (const t of timers.current) window.clearTimeout(t);
      timers.current = [];
    },
    [],
  );

  useIsoLayoutEffect(() => {
    const prev = prevRef.current;
    prevRef.current = state;
    if (prev && (prev.handId !== state.handId || prev.roomCode !== state.roomCode)) {
      for (const t of timers.current) window.clearTimeout(t);
      timers.current = [];
      setEvents([]);
      setLastStamp({});
    }
    const drafts = diffSeatActions(prev, state);
    if (drafts.length === 0) return;
    const fresh = drafts.map(d => ({ ...d, id: idRef.current++ }));
    setEvents((list) => [...list, ...fresh]);

    const stamps: Record<string, number> = {};
    for (const ev of fresh) {
      if (ev.kind === 'check' || ev.kind === 'call' || ev.kind === 'bet' || ev.kind === 'raise' || ev.kind === 'allin') {
        stamps[ev.playerId] = ev.id;
      }
    }
    if (Object.keys(stamps).length > 0) setLastStamp((m) => ({ ...m, ...stamps }));

    let wonPlayed = false;
    const later = (ms: number, fn: () => void) => {
      if (ms <= 0) fn();
      else timers.current.push(window.setTimeout(fn, ms));
    };
    for (const ev of fresh) {
      const cue = sound ? seatActionSound(ev, state.config.bigBlind, heroRef.current) : null;
      if (cue && !(ev.kind === 'win' && wonPlayed)) {
        // one cascade per hand, not per winner
        if (ev.kind === 'win') wonPlayed = true;
        const at = (ev.delay + (ev.kind === 'check' ? CHECK_SOUND_LEAD_S : ev.kind === 'win' || ev.kind === 'return' ? MOTION.toWinner * 0.6 : 0)) * 1000;
        later(at, () => soundEngine.play(cue.name, { gain: cue.gain }));
        if (ev.kind === 'win' && heroRef.current !== null && fresh.some((w) => w.kind === 'win' && w.playerId === heroRef.current)) {
          later(at + WIN_HERO_LAG_MS, () => soundEngine.play('winHero'));
        }
      }
      const ttl = ev.delay * 1000 + EVENT_TTL_MS;
      timers.current.push(window.setTimeout(() => setEvents((list) => list.filter((x) => x.id !== ev.id)), ttl));
    }
  }, [state]);

  const current = useMemo(() => events.filter(e => (e.kind !== 'win' && e.kind !== 'return') || (
    e.roomCode === state.roomCode && e.handId === state.handId &&
    state.seats[e.seatIndex]?.playerId === e.playerId
  )), [events, state]);
  return { events: current, lastStamp };
}
