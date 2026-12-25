import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { MOTION, diffSeatActions, slideSeconds } from '../hooks/useSeatActionEvents';
import type { PublicSeatState, PublicTableState } from '../../shared/types/protocol';

/**
 * Showdown in readable phases. The server sends the whole result in ONE snapshot: the closing action, cleared
 * bets, both hands face up, hand names, the winner and the paid stacks. Shown at once, a "Call" still stands at a
 * seat while the winner is already marked and the stacks have already changed.
 *
 * The client therefore plays that one snapshot as four views of the SAME server truth (nothing is invented, the
 * last view is the snapshot itself):
 *
 *   action  (0 ms)    the closing action and the sweep of the street bets into the pot; hands still face down,
 *                     no hand names, no winner, stacks before the payout
 *   reveal            hands turn face up, hand names appear
 *   mark              winner ring, winning cards, winner line; the pot share starts to fly, stacks still unpaid
 *   paid              the server snapshot, unchanged
 *
 * Only display state is staged. Rules, amounts and the protocol are untouched; `handId` and `actionSeq` are the
 * snapshot's own in every view.
 */
type ShowdownPhase = 'action' | 'reveal' | 'mark' | 'paid';

/** A community card needs this long to land and turn (the flop's three cards are staggered). */
export const BOARD_DEAL_MS = 450;
export const FLOP_STAGGER_MS = 260;
/** The last community card of an all-in runout is read this long before the winner is marked. */
export const BOARD_READ_MS = 650;

export interface ShowdownStage {
  phase: ShowdownPhase;
  /** Milliseconds after the snapshot arrived. */
  atMs: number;
  state: PublicTableState;
}

/** Hands turn and are read before the winner is marked. */
export const REVEAL_HOLD_MS = 640;
/** Small breath between the sweep into the pot and the turn of the hands. */
const REVEAL_LEAD_MS = 80;
/** The pot share lands this long after the winner is marked (win event lead 0.1 s + the glide). */
export const PAY_AFTER_MARK_MS = Math.round((0.1 + MOTION.toWinner) * 1000) + 40;

const shows = (s: PublicSeatState | null): boolean => !!s && !!s.holeCards && s.holeCards.some(Boolean);

/**
 * The unmatched top of an all-in comes back with the snapshot that closes betting. In the first view it is still
 * on its way (the return flight of useChipFlights), so the owner's stack shows it only from the next view on.
 */
function holdReturn(prev: PublicTableState, next: PublicTableState, seats: Array<PublicSeatState | null>): Array<PublicSeatState | null> {
  const r = next.uncalledReturn;
  if (!r || r.handId !== next.handId || prev.uncalledReturn?.handId === next.handId) return seats;
  return seats.map((s, i) => (s && i === r.seatIndex && s.playerId === r.playerId ? { ...s, stack: Math.max(0, s.stack - r.amount) } : s));
}

/** End of the chip motion of one view (bet slides, sweep, uncalled return). */
function motionEnd(prev: PublicTableState, view: PublicTableState): number {
  let end = 0;
  for (const ev of diffSeatActions(prev, view)) {
    const e = ev.kind === 'collect' ? ev.delay + MOTION.collect : ev.kind === 'return' ? ev.delay + MOTION.toWinner : ev.delay + slideSeconds(ev);
    end = Math.max(end, e);
  }
  return end;
}

/**
 * The views of a hand-ending showdown snapshot, or null when the snapshot is shown as it is: first snapshot after
 * a join, another hand, a win without showdown (nobody tables cards, nothing to order), or a result that was
 * already on screen.
 */
export function stageShowdown(prev: PublicTableState | null, next: PublicTableState, mySeatIndex: number | null): ShowdownStage[] | null {
  const log = next.lastHandLog;
  if (!prev || !log || prev.handId !== next.handId) return null;
  if (prev.lastHandLog && prev.lastHandLog.handId === log.handId) return null;
  if (next.street !== 'showdown' || prev.street === 'showdown') return null;
  // A real showdown: at least one other seat tables its cards with this snapshot or already has them open.
  const tabled = next.seats.filter((s, i) => i !== mySeatIndex && shows(s) && s!.status !== 'folded');
  if (tabled.length === 0) return null;

  const winOf = new Map<string, number>();
  for (const w of log.winners) winOf.set(w.playerId, (winOf.get(w.playerId) ?? 0) + w.amount);
  const potBeforePay = Math.max(next.potTotal, log.winners.reduce((sum, w) => sum + w.amount, 0) + (log.rakeCollected ?? 0));

  /** Nor does a stool tell its place in the tournament before the chips are paid. */
  const unpaid = (s: PublicSeatState | null, i: number): PublicSeatState | null =>
    s ? { ...s, stack: Math.max(0, s.stack - (winOf.get(s.playerId) ?? 0)), place: prev.seats[i]?.place } : s;

  // action: the snapshot without its result. Hands, hand names and reveal counters as they were before.
  const actionSeats = next.seats.map((s, i) => {
    const p = prev.seats[i];
    const u = unpaid(s, i);
    if (!u || !p || p.playerId !== u.playerId) return u;
    return { ...u, holeCards: p.holeCards, shownCardIndices: p.shownCardIndices, revealSeq: p.revealSeq, lastActionLabel: p.lastActionLabel };
  });
  const base = { ...next, tournament: prev.tournament, potTotal: potBeforePay, lastHandLog: prev.lastHandLog, showWindowHandId: prev.showWindowHandId ?? null, canDealerRevealRemainingBoard: false };
  // The street label stays as it was: at "showdown" every live hand counts as tabled, the own one included.
  const action: PublicTableState = { ...base, street: prev.street, seats: holdReturn(prev, next, actionSeats) };
  const reveal: PublicTableState = { ...base, seats: next.seats.map(unpaid) };
  const mark: PublicTableState = { ...next, tournament: prev.tournament, potTotal: potBeforePay, seats: next.seats.map(unpaid) };

  // The sweep ends when the last street bet has reached the pot (same clock as the chip choreography).
  const sweepEnd = motionEnd(prev, action);
  const sameCards = (x: PublicSeatState['holeCards'], y: PublicSeatState['holeCards']) => JSON.stringify(x ?? null) === JSON.stringify(y ?? null);
  const handsTurn = actionSeats.some((s, i) => !!s && !sameCards(s.holeCards, next.seats[i]?.holeCards ?? null));
  const revealAt = Math.round(sweepEnd * 1000) + REVEAL_LEAD_MS;
  // End of an all-in runout: the hands lie open since the call, this snapshot deals the last community card(s)
  // together with the result. Nothing turns, so there is no reveal view: the card lands, is read, then the win is
  // marked. Hand names and the winner never appear before that card can be read.
  const dealt = Math.max(0, next.board.length - prev.board.length);
  const boardRead = dealt > 0 ? BOARD_DEAL_MS + (dealt >= 3 ? FLOP_STAGGER_MS : 0) + BOARD_READ_MS : 0;
  if (!handsTurn) {
    const markAt = Math.max(revealAt, boardRead);
    return [
      { phase: 'action', atMs: 0, state: action },
      { phase: 'mark', atMs: markAt, state: mark },
      { phase: 'paid', atMs: markAt + PAY_AFTER_MARK_MS, state: next },
    ];
  }
  const markAt = Math.max(revealAt + REVEAL_HOLD_MS, boardRead);
  return [
    { phase: 'action', atMs: 0, state: action },
    { phase: 'reveal', atMs: revealAt, state: reveal },
    { phase: 'mark', atMs: markAt, state: mark },
    { phase: 'paid', atMs: markAt + PAY_AFTER_MARK_MS, state: next },
  ];
}

/**
 * Start of an all-in runout. The server sends the closing call, the cleared street bets and the tabled hands in
 * one snapshot (the board follows street by street). Played as two views: first the call and the sweep of the
 * bets with the hands still face down, then the snapshot itself, where the hands turn once. The reveal counter of
 * the first view is the old one, so a hand is thrown exactly once. Null when nothing is tabled by this snapshot.
 */
export function stageRunoutStart(prev: PublicTableState | null, next: PublicTableState, mySeatIndex: number | null): ShowdownStage[] | null {
  if (!prev || prev.handId !== next.handId || !next.handId) return null;
  if (next.street === 'showdown' || next.street === 'waiting' || prev.street !== next.street) return null;
  if (next.activeSeatIndex !== null || prev.activeSeatIndex === null) return null;
  if (next.lastHandLog && next.lastHandLog.handId === next.handId) return null;
  const opens = next.seats.some((s, i) => i !== mySeatIndex && shows(s) && s!.status !== 'folded' && !shows(prev.seats[i] ?? null));
  if (!opens) return null;
  const seats = next.seats.map((s, i) => {
    const p = prev.seats[i];
    if (!s || !p || p.playerId !== s.playerId) return s;
    return { ...s, holeCards: p.holeCards, shownCardIndices: p.shownCardIndices, revealSeq: p.revealSeq };
  });
  const action: PublicTableState = { ...next, twiceOffer: null, seats: holdReturn(prev, next, seats) };
  const sweepEnd = motionEnd(prev, action);
  return [
    { phase: 'action', atMs: 0, state: action },
    { phase: 'reveal', atMs: Math.round(sweepEnd * 1000) + REVEAL_LEAD_MS, state: next },
  ];
}

/** The views a new snapshot is played through, or null when it is shown as it is. */
export function stageSnapshot(prev: PublicTableState | null, next: PublicTableState, mySeatIndex: number | null): ShowdownStage[] | null {
  return stageShowdown(prev, next, mySeatIndex) ?? stageRunoutStart(prev, next, mySeatIndex);
}

/**
 * The table state as it is shown: every snapshot at once, except a showdown result, which is played through its
 * phases. A newer snapshot always wins (the phases of the old one stop, nothing is replayed), and with reduced
 * motion the result stands at once. Lives above the layouts, so a rotation neither restarts nor skips a phase.
 */
export function useStagedTableState(live: PublicTableState | null, mySeatIndex: number | null, reduced: boolean): PublicTableState | null {
  const [, rerender] = useState(0);
  const last = useRef<PublicTableState | null>(null);
  const shown = useRef<PublicTableState | null>(live);
  const timers = useRef<number[]>([]);

  // The seat and the motion setting are read when a snapshot arrives; a change of them alone never restages.
  const play = useEffectEvent(() => {
    for (const t of timers.current) window.clearTimeout(t);
    timers.current = [];
    const prev = last.current;
    last.current = live;
    const stages = live && !reduced && document.visibilityState !== 'hidden' ? stageSnapshot(prev, live, mySeatIndex) : null;
    if (!live || !stages) {
      shown.current = live;
      rerender((n) => n + 1);
      return;
    }
    shown.current = stages[0].state;
    rerender((n) => n + 1);
    for (const st of stages.slice(1)) {
      timers.current.push(window.setTimeout(() => {
        shown.current = st.state;
        rerender((n) => n + 1);
      }, st.atMs));
    }
  });
  useEffect(() => play(), [live]);

  useEffect(() => () => { for (const t of timers.current) window.clearTimeout(t); }, []);

  // Render with a new snapshot, before the effect ran: show its first view at once (never a frame of the result).
  if (live !== last.current) {
    const stages = live && !reduced ? stageSnapshot(last.current, live, mySeatIndex) : null;
    return stages ? stages[0].state : live;
  }
  return shown.current;
}
