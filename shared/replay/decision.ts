import type { HandReplay, ReplayFrame } from './handReplay';
import { watchesFromSeat } from './handReplay';

export type Choice = 'fold' | 'check' | 'call' | 'bet' | 'raise';

/** The moment of a hand worth asking a friend about: what the sharer could do there, and what they did. */
export interface Decision {
  /** Frame in which it is the sharer's turn. */
  frame: number;
  options: Choice[];
  /** Chips a Call costs. */
  toCall: number;
  did: Choice;
  /** Total of the street after a Bet or a Raise. */
  to: number;
}

/** Below this nobody has to think. */
const LEAST_BB = 4;

/** The sharer's decision about the most chips. Null: their cards are not in the replay, or the hand had none worth a question. */
export function bigDecision(r: HandReplay, frames: readonly ReplayFrame[]): Decision | null {
  if (watchesFromSeat(r) === null) return null;
  let best: Decision | null = null;
  let most = LEAST_BB * r.bb - 1;
  r.actions.forEach((a, i) => {
    if (a.seat !== 0) return;
    // The first frame holds the blinds; every action but the last brings one more (replayFrames).
    const { state } = frames[i];
    const me = state.seats[0]!;
    const toCall = Math.min(me.stack, state.currentHighBet - me.currentBet);
    const weight = Math.max(a.chips, toCall);
    if (weight <= most) return;
    most = weight;
    const to = me.currentBet + a.chips;
    const raises = a.action === 'allin' ? to > state.currentHighBet : a.action === 'raise' || a.action === 'bet';
    const up: Choice = toCall > 0 ? 'raise' : 'bet';
    best = {
      frame: i, toCall, to,
      options: [...(toCall > 0 ? (['fold', 'call'] as const) : (['check'] as const)), ...(me.stack > toCall ? [up] : [])],
      did: raises ? up : a.action === 'fold' ? 'fold' : toCall > 0 ? 'call' : 'check',
    };
  });
  return best;
}
