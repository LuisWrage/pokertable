import { diffSeatActions } from '../hooks/useSeatActionEvents';
import type { PublicTableState } from '../types/protocol';

/**
 * Screen-edge glow (components/table/TableEdgeGlow.tsx): pure rules, no React / DOM (tests/tableEdgeGlow.test.ts).
 *
 * Layer A, steady breath, strictly while the local hero is on the clock:
 *   blue (#4EA3DE) when a check is possible, orange (#E67E2B) when there is something to call.
 * Layer B, one-shot pulses on real new actions (never on the first snapshot after a join / reload):
 *   red    (#D9443C): the hero folds (button, shortcut, drag-to-fold); never for an opponent's fold
 *   orange (#E67E2B): another player or bot bets / raises (or shoves all-in above the current street bet)
 *   blue   (#4EA3DE): anybody calls after the street has already seen a raise (a plain preflop limp does not count)
 */
export type SteadyGlow = 'none' | 'blue' | 'orange';
export type PulseColor = 'red' | 'orange' | 'blue';

export const EDGE_GLOW = {
  blue: { rgb: '78, 163, 222', steadyPeak: 0.24, steadyMs: 2200, pulsePeak: 0.28, riseMs: 90, totalMs: 420 },
  orange: { rgb: '230, 126, 43', steadyPeak: 0.28, steadyMs: 1900, pulsePeak: 0.3, riseMs: 90, totalMs: 440 },
  red: { rgb: '217, 68, 60', steadyPeak: 0, steadyMs: 0, pulsePeak: 0.36, riseMs: 100, totalMs: 500 },
} as const;

/** Layer A fades out over this long when the hero's turn ends. */
export const STEADY_FADE_MS = 260;

export interface SteadyInput {
  /** The local hero is on the clock (never true for spectators, folded heroes, other seats' turns, showdown). */
  isHeroTurn: boolean;
  /** Chips the hero has to put in to stay in the hand (0 = check possible). */
  callAmount: number;
  /** WORK (camouflage) mode: the whole overlay is hidden. */
  workMode?: boolean;
}

export function steadyGlow({ isHeroTurn, callAmount, workMode = false }: SteadyInput): SteadyGlow {
  if (workMode || !isHeroTurn) return 'none';
  return callAmount > 0 ? 'orange' : 'blue';
}

/** Per-street memory of the pulse layer. */
export interface EdgeGlowTracker {
  handId: string;
  street: PublicTableState['street'];
  /** A bet / raise has already happened in the current betting round. */
  hasRaiseOnCurrentStreet: boolean;
}

export interface EdgeGlowStep {
  tracker: EdgeGlowTracker;
  /** Colour of the one-shot pulse this snapshot fires, or null. */
  pulse: PulseColor | null;
  /** Hand changed (or the table went back to waiting): running pulses are dropped. */
  reset: boolean;
}

/** The street was already raised in this snapshot (used for the first snapshot after a join: no pulse, only memory). */
function raisedIn(state: PublicTableState): boolean {
  if (state.street === 'waiting' || state.street === 'showdown') return false;
  return state.currentHighBet > (state.street === 'preflop' ? state.config.bigBlind : 0);
}

export function initEdgeGlowTracker(state: PublicTableState): EdgeGlowTracker {
  return { handId: state.handId, street: state.street, hasRaiseOnCurrentStreet: raisedIn(state) };
}

const PRIORITY: Record<PulseColor, number> = { red: 3, orange: 2, blue: 1 };

/**
 * One step per public snapshot. `prev` null (join, reload, historic snapshot) never pulses: it only seeds the
 * tracker. The action that closes a betting round arrives together with the street change, so calls are judged
 * against the raise memory of the street they were made on, before that memory is cleared for the new street.
 */
export function stepEdgeGlow(
  prev: PublicTableState | null,
  next: PublicTableState,
  heroSeatIndex: number | null,
  tracker: EdgeGlowTracker | null,
): EdgeGlowStep {
  if (!prev || !tracker) return { tracker: initEdgeGlowTracker(next), pulse: null, reset: true };
  if (prev.handId !== next.handId) return { tracker: initEdgeGlowTracker(next), pulse: null, reset: true };

  let raised = tracker.hasRaiseOnCurrentStreet;
  let pulse: PulseColor | null = null;
  const fire = (c: PulseColor) => {
    if (!pulse || PRIORITY[c] > PRIORITY[pulse]) pulse = c;
  };

  for (const ev of diffSeatActions(prev, next)) {
    const isHero = heroSeatIndex !== null && ev.seatIndex === heroSeatIndex;
    const before = prev.seats[ev.seatIndex];
    const betAfter = (before?.currentBet ?? 0) + ev.amount;
    const raises =
      ev.kind === 'raise' || ev.kind === 'bet' || (ev.kind === 'allin' && betAfter > prev.currentHighBet);
    if (ev.kind === 'fold') {
      if (isHero) fire('red');
    } else if (raises) {
      raised = true;
      if (!isHero) fire('orange');
    } else if (ev.kind === 'call' || ev.kind === 'allin') {
      // A call (also an all-in for less) after the street has been raised.
      if (raised && ev.amount > 0) fire('blue');
    }
  }

  const streetChanged = prev.street !== next.street;
  return {
    tracker: { handId: next.handId, street: next.street, hasRaiseOnCurrentStreet: streetChanged ? false : raised },
    pulse,
    reset: false,
  };
}
