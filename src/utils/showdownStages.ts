import { useEffect, useRef, useState } from 'react';
import { MOTION, diffSeatActions, slideSeconds } from '../hooks/useSeatActionEvents';
import type { PublicSeatState, PublicTableState } from '../types/protocol';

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
export type ShowdownPhase = 'action' | 'reveal' | 'mark' | 'paid';

export interface ShowdownStage {
  phase: ShowdownPhase;
  /** Milliseconds after the snapshot arrived. */
  atMs: number;
  state: PublicTableState;
}

/** Hands turn and are read before the winner is marked. */
export const REVEAL_HOLD_MS = 640;
/** Small breath between the sweep into the pot and the turn of the hands. */
export const REVEAL_LEAD_MS = 80;
/** The pot share lands this long after the winner is marked (win event lead 0.1 s + the glide). */
export const PAY_AFTER_MARK_MS = Math.round((0.1 + MOTION.toWinner) * 1000) + 40;

const shows = (s: PublicSeatState | null): boolean => !!s && !!s.holeCards && s.holeCards.some(Boolean);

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

  const unpaid = (s: PublicSeatState | null): PublicSeatState | null =>
    s ? { ...s, stack: Math.max(0, s.stack - (winOf.get(s.playerId) ?? 0)) } : s;

  // action: the snapshot without its result. Hands, hand names and reveal counters as they were before.
  const actionSeats = next.seats.map((s, i) => {
    const p = prev.seats[i];
    const u = unpaid(s);
    if (!u || !p || p.playerId !== u.playerId) return u;
    return { ...u, holeCards: p.holeCards, shownCardIndices: p.shownCardIndices, revealSeq: p.revealSeq, lastActionLabel: p.lastActionLabel };
  });
  const base = { ...next, potTotal: potBeforePay, lastHandLog: prev.lastHandLog, showWindowHandId: prev.showWindowHandId ?? null, canDealerRevealRemainingBoard: false };
  // The street label stays as it was: at "showdown" every live hand counts as tabled, the own one included.
  const action: PublicTableState = { ...base, street: prev.street, seats: actionSeats };
  const reveal: PublicTableState = { ...base, seats: next.seats.map(unpaid) };
  const mark: PublicTableState = { ...next, potTotal: potBeforePay, seats: next.seats.map(unpaid) };

  // The sweep ends when the last street bet has reached the pot (same clock as the chip choreography).
  let sweepEnd = 0;
  for (const ev of diffSeatActions(prev, action)) {
    sweepEnd = Math.max(sweepEnd, ev.kind === 'collect' ? ev.delay + MOTION.collect : ev.delay + slideSeconds(ev));
  }
  const nothingNew = actionSeats.every((s, i) => !s || (s.holeCards === next.seats[i]?.holeCards && s.lastActionLabel === next.seats[i]?.lastActionLabel));
  const revealAt = Math.round(sweepEnd * 1000) + REVEAL_LEAD_MS;
  const markAt = revealAt + (nothingNew ? 0 : REVEAL_HOLD_MS);
  return [
    { phase: 'action', atMs: 0, state: action },
    { phase: 'reveal', atMs: revealAt, state: reveal },
    { phase: 'mark', atMs: markAt, state: mark },
    { phase: 'paid', atMs: markAt + PAY_AFTER_MARK_MS, state: next },
  ];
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

  useEffect(() => {
    for (const t of timers.current) window.clearTimeout(t);
    timers.current = [];
    const prev = last.current;
    last.current = live;
    const stages = live && !reduced && document.visibilityState !== 'hidden' ? stageShowdown(prev, live, mySeatIndex) : null;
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
    // mySeatIndex / reduced changing alone never restages: they are read when a snapshot arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live]);

  useEffect(() => () => { for (const t of timers.current) window.clearTimeout(t); }, []);

  // Render with a new snapshot, before the effect ran: show its first view at once (never a frame of the result).
  if (live !== last.current) {
    const stages = live && !reduced ? stageShowdown(last.current, live, mySeatIndex) : null;
    return stages ? stages[0].state : live;
  }
  return shown.current;
}
