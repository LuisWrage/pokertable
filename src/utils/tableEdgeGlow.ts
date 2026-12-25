import { diffSeatActions } from '../hooks/useSeatActionEvents';
import type { PublicTableState } from '../../shared/types/protocol';

/**
 * Screen-edge glow (components/table/TableEdgeGlow.tsx): pure rules, no React / DOM (tests/tableEdgeGlow.test.ts).
 *
 * Layer A, a still and faint light, strictly while the local hero is on the clock (it does not breathe: the
 *   own seat ring and the action buttons carry the turn, the edge only tints the room):
 *   blue when a check is possible, orange when there is something to call.
 * Layer B, one-shot pulses on real new actions (never on the first snapshot after a join / reload):
 *   no pulse for a fold, neither the hero's nor an opponent's: a normal fold is no alarm, the seat shows it
 *   orange: another player or bot bets / raises (or shoves all-in above the current street bet)
 *   blue: anybody calls after the street has already seen a raise (a plain preflop limp does not count)
 */
export type SteadyGlow = 'none' | 'blue' | 'orange';
export type PulseColor = 'orange' | 'blue';

/** How long one pulse runs. Its colours and its shape stand in styles/edge-glow.css. */
export const PULSE_MS: Record<PulseColor, number> = { blue: 900, orange: 940 };

/**
 * Every pulse has the same shape, only stretched: the peak sits at this share of its run. It must match the
 * `28%` keyframe of `kyoto-edge-pulse` in styles/edge-glow.css (tests/tableEdgeGlow.test.ts checks both).
 */
export const PULSE_RISE_SHARE = 0.28;

/** Layer A fades in over this long when the hero's turn starts (a soft swell, not a switch). */
export const STEADY_FADE_IN_MS = 420;
/** Layer A fades out over this long when the hero's turn ends. */
export const STEADY_FADE_MS = 320;
/** At most this many one-shot pulses glow at once; a newer one overlays the older ones instead of restarting. */
export const MAX_LIVE_PULSES = 3;

export interface LivePulse {
  /** Unique per fired pulse: the React key of its layer. */
  pulseKey: number;
  color: PulseColor;
}

/**
 * Adds a fired pulse on top of the ones still fading. Bots often act within a few hundred ms of each other; a
 * restart of one shared layer would drop the running glow to 0 and flash it back.
 */
export function pushPulse(live: readonly LivePulse[], next: LivePulse, max = MAX_LIVE_PULSES): LivePulse[] {
  const out = [...live, next];
  return out.length > max ? out.slice(out.length - max) : out;
}

/** Removes a pulse once its animation has finished. */
export function dropPulse(live: readonly LivePulse[], pulseKey: number): LivePulse[] {
  return live.some((p) => p.pulseKey === pulseKey) ? live.filter((p) => p.pulseKey !== pulseKey) : (live as LivePulse[]);
}

export interface SteadyInput {
  /** The local hero is on the clock (never true for spectators, folded heroes, other seats' turns, showdown). */
  isHeroTurn: boolean;
  /** Chips the hero has to put in to stay in the hand (0 = check possible). */
  callAmount: number;
}

export function steadyGlow({ isHeroTurn, callAmount }: SteadyInput): SteadyGlow {
  if (!isHeroTurn) return 'none';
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
  for (const ev of diffSeatActions(prev, next)) {
    const isHero = heroSeatIndex !== null && ev.seatIndex === heroSeatIndex;
    const before = prev.seats[ev.seatIndex];
    const betAfter = (before?.currentBet ?? 0) + ev.amount;
    const raises =
      ev.kind === 'raise' || ev.kind === 'bet' || (ev.kind === 'allin' && betAfter > prev.currentHighBet);
    // No edge light for a fold (own or foreign): the seat dims and the cards leave, that is the whole cue.
    if (raises) {
      raised = true;
      if (!isHero) pulse = 'orange';
    } else if (ev.kind === 'call' || ev.kind === 'allin') {
      // A call (also an all-in for less) after the street has been raised.
      if (raised && ev.amount > 0) pulse ??= 'blue'; // a raise in the same snapshot outshines it
    }
  }

  const streetChanged = prev.street !== next.street;
  return {
    tracker: { handId: next.handId, street: next.street, hasRaiseOnCurrentStreet: streetChanged ? false : raised },
    pulse,
    reset: false,
  };
}
