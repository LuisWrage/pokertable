import { useRef } from 'react';
import type { SeatActionEvent, SeatActionKind } from '../../hooks/useSeatActionEvents';
import { MOTION } from '../../hooks/useSeatActionEvents';

type CalloutKind = 'win' | 'raise' | 'check' | 'fold';

const TEXT: Partial<Record<SeatActionKind, string>> = {
  check: 'Check',
  call: 'Call',
  bet: 'Bet',
  raise: 'Raise',
  allin: 'All-In',
  win: 'Gewinnt',
};

/** Kind of each event: Bet and All-In look and move like Raise, Call like Check. */
const FAMILY: Partial<Record<SeatActionKind, CalloutKind>> = {
  check: 'check',
  call: 'check',
  bet: 'raise',
  raise: 'raise',
  allin: 'raise',
  fold: 'fold',
  win: 'win',
};

/**
 * The one callout a seat shows right now: a win beats every action of the same hand (it ends the hand), otherwise the
 * newest finished action. Blinds, chip sweeps and pot slides never get a callout. Pure, for the tests.
 */
export function pickCallout(events: readonly SeatActionEvent[]): SeatActionEvent | null {
  let win: SeatActionEvent | null = null;
  let action: SeatActionEvent | null = null;
  for (const ev of events) {
    const fam = FAMILY[ev.kind];
    if (!fam) continue;
    if (fam === 'win') {
      if (!win || ev.id > win.id) win = ev;
    } else if (!action || ev.id > action.id) {
      action = ev;
    }
  }
  return win ?? action;
}

/** Seconds after the state arrived at which the callout comes: a win lands with the pot. */
export function calloutDelay(ev: SeatActionEvent): number {
  return ev.kind === 'win' ? ev.delay + MOTION.toWinner * 0.6 : ev.delay;
}

/**
 * What the callout says: the word and, where chips were paid, the price: "Call 50" is what was added, "Raise 120" what
 * now lies in front of the seat (`bet`). A win with a gain says nothing here: its "+340" (WinPlus) stands in this place.
 * A fold neither: the stool itself says "Fold" from the same moment on (seatFlag.ts).
 */
export function calloutText(ev: SeatActionEvent, bet: number, fmt: (chips: number) => string): string | null {
  if (ev.kind === 'win' && (ev.net ?? 0) > 0) return null;
  const word = TEXT[ev.kind] ?? null;
  const paid = ev.kind === 'call' ? ev.amount : ev.kind === 'bet' || ev.kind === 'raise' ? Math.max(bet, ev.amount) : 0;
  return paid > 0 ? `${word} ${fmt(paid)}` : word;
}

interface Props {
  seatIndex: number;
  handId: string;
  /** Live choreography events of this seat. */
  events: readonly SeatActionEvent[];
  /** The bet that lies in front of the seat, and how amounts are written at this table. */
  bet: number;
  fmt: (chips: number) => string;
  /**
   * Text area of the callout around the stool. Default "above". The desktop and landscape table use "below" for
   * the bottom row (above lies the bright rail with that seat's cards) and "right" for the own seat and the
   * top-centre seat (the own hand strength lies left, the status line above).
   */
  side?: 'above' | 'below' | 'left' | 'right';
}

/**
 * The tag at a player's stool (above it, or in the seat's own free text area, see `side`) that says the finished action
 * for humans and bots alike: "Raise 120", "Check", "All-In". One per seat at a time (keyed
 * `${seatIndex}-${eventId}`, so a new action replaces a running one at once); the outer wrapper only positions, the inner
 * span carries the motion. Tags of a finished hand vanish when the next hand is dealt.
 */
export default function SeatActionCallout({ seatIndex, handId, events, bet, fmt, side = 'above' }: Props) {
  // Hand each event arrived in and what it said then: a new deal (handId change) drops callouts that are still running.
  const seen = useRef(new Map<number, { handId: string; text: string | null }>());
  const ev = pickCallout(events);
  if (ev && !seen.current.has(ev.id)) {
    seen.current.set(ev.id, { handId, text: calloutText(ev, bet, fmt) });
    if (seen.current.size > 64) seen.current.delete(seen.current.keys().next().value as number);
  }
  const said = ev && seen.current.get(ev.id);
  if (!ev || !said || said.handId !== handId || !said.text) return null;
  return (
    <div className={`kyoto-callout-anchor is-${side}`} aria-hidden>
      <span
        key={`${seatIndex}-${ev.id}`}
        className={`kyoto-callout is-${FAMILY[ev.kind]}${ev.kind === 'allin' ? ' is-allin' : ''}`}
        data-qa="seat-callout"
        data-kind={ev.kind}
        style={{ animationDelay: `${calloutDelay(ev)}s` }}
      >
        {said.text}
      </span>
    </div>
  );
}
