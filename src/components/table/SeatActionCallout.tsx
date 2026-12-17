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
  fold: 'Fold',
  win: 'WIN',
};

/** Motion family of each event: Bet / All-In move like Raise, Call like Check. */
const FAMILY: Partial<Record<SeatActionKind, CalloutKind>> = {
  check: 'check',
  call: 'check',
  bet: 'raise',
  raise: 'raise',
  allin: 'raise',
  fold: 'fold',
  win: 'win',
};

/** Total lifetime of each callout (ms): pop + hold + fade, matching the keyframes in kyoto-callouts.css. */
export const CALLOUT_MS: Record<CalloutKind, number> = {
  win: 260 + 1450 + 320,
  raise: 220 + 1050 + 240,
  check: 190 + 950 + 220,
  fold: 170 + 850 + 220,
};

/**
 * The one callout a seat shows right now: WIN beats every action of the same hand (it ends the hand), otherwise the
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

/** Seconds after the state arrived at which the callout pops: WIN lands with the jade stool glow. */
export function calloutDelay(ev: SeatActionEvent): number {
  return ev.kind === 'win' ? ev.delay + MOTION.toWinner * 0.6 : ev.delay;
}

interface Props {
  seatIndex: number;
  handId: string;
  /** Live choreography events of this seat. */
  events: readonly SeatActionEvent[];
  /** Top-centre stool right under the turn banner: callout hugs the stool rim. */
  top?: boolean;
  /**
   * Text area of the callout around the stool. Default "above". The desktop and landscape table use "below" for
   * the bottom row (above lies the bright rail with that seat's cards) and "right" for the own seat and the
   * top-centre seat (the own hand strength lies left, the status line above).
   */
  side?: 'above' | 'below' | 'right';
}

/**
 * Frameless white callout at a player's stool (above it, or in the seat's own free text area, see `side`): a bold "WIN" for every winner (split pots: all of them) and
 * the finished action ("Raise", "Check", "Fold", "Call", "Bet", "All-In") for humans and bots alike. One callout per
 * seat at a time (keyed `${seatIndex}-${eventId}`, so a new action replaces a running one at once); the outer wrapper
 * only positions, the inner span carries the pop / hold / fade. Callouts of a finished hand vanish when the next hand
 * is dealt.
 */
export default function SeatActionCallout({ seatIndex, handId, events, top = false, side = 'above' }: Props) {
  // Hand each event arrived in: a new deal (handId change) drops callouts that are still running.
  const seenIn = useRef(new Map<number, string>());
  const ev = pickCallout(events);
  if (ev && !seenIn.current.has(ev.id)) {
    seenIn.current.set(ev.id, handId);
    if (seenIn.current.size > 64) seenIn.current.delete(seenIn.current.keys().next().value as number);
  }
  if (!ev || seenIn.current.get(ev.id) !== handId) return null;
  const fam = FAMILY[ev.kind] as CalloutKind;
  return (
    <div className={`kyoto-callout-anchor ${top ? 'is-top' : ''} ${side !== 'above' ? `is-${side}` : ''}`} data-side={side} aria-hidden>
      <span
        key={`${seatIndex}-${ev.id}`}
        className={`kyoto-callout is-${fam}`}
        data-qa="seat-callout"
        data-kind={ev.kind}
        style={{ animationDelay: `${calloutDelay(ev)}s` }}
      >
        {TEXT[ev.kind]}
      </span>
    </div>
  );
}
