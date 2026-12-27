import type { SuitColors } from '../../cosmetics/suitColors';
import type { CardCode, PublicSeatState, PublicTableState } from '../../../shared/types/protocol';

export interface ActionOptions {
  isMyTurn: boolean;
  toCall: number;
  canCheck: boolean;
  /** 'bet' when nobody has bet this street, otherwise 'raise'. */
  aggressiveKind: 'bet' | 'raise';
  /** Minimum legal "raise/bet to" total. */
  minTo: number;
  /** Maximum "raise/bet to" total (all-in). */
  maxTo: number;
  canRaise: boolean;
  callAmount: number;
  callIsAllIn: boolean;
}

export function isHandLive(state: PublicTableState): boolean {
  return state.street !== 'waiting' && state.street !== 'showdown';
}

export function computeActionOptions(state: PublicTableState, me: PublicSeatState | null): ActionOptions {
  const none: ActionOptions = {
    isMyTurn: false, toCall: 0, canCheck: false, aggressiveKind: 'bet',
    minTo: 0, maxTo: 0, canRaise: false, callAmount: 0, callIsAllIn: false,
  };
  if (!me) return none;
  const isMyTurn =
    isHandLive(state) && !state.isPaused && state.activeSeatIndex === me.seatIndex && me.status === 'active';
  const toCall = Math.max(0, state.currentHighBet - me.currentBet);
  const maxTo = me.currentBet + me.stack;
  const callAmount = Math.min(toCall, me.stack);
  const minTo = Math.min(Math.max(state.minRaiseTo, state.currentHighBet + 1), maxTo);
  const canRaise = me.stack > toCall && maxTo > state.currentHighBet && !(isMyTurn && state.raiseAllowed === false);
  return {
    isMyTurn,
    toCall,
    canCheck: toCall === 0,
    aggressiveKind: state.currentHighBet === 0 ? 'bet' : 'raise',
    minTo,
    maxTo,
    canRaise,
    callAmount,
    callIsAllIn: toCall >= me.stack && me.stack > 0,
  };
}

export function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

export interface Preset {
  id: 'p0.5' | 'p0.75' | 'pot' | 'allin';
  /** What the amount is: a share of the pot, the least that is allowed, or everything. */
  label: string;
  /** Street total ("raise to"); null where this size cannot be bet. */
  amount: number | null;
  /** Why it cannot be bet. */
  off?: 'zu klein' | 'zu hoch';
}

const POT_SHARES = [['p0.5', 0.5, '\u00BD\u00A0Pot'], ['p0.75', 0.75, '\u00BE\u00A0Pot'], ['pot', 1, 'Pot']] as const;

/**
 * Quick sizes: half, three quarters and the whole pot after the call, on every street, and All-In. Each is rounded to
 * whole small blinds; the first one below the least that is allowed becomes that least. Always the same four in the same
 * order, so a hand finds them without looking, and never the same amount twice: what the minimum or the stack leaves no
 * amount of its own keeps its place and says why.
 */
export function buildPresets(state: Pick<PublicTableState, 'potTotal' | 'currentHighBet' | 'config'>, opts: Pick<ActionOptions, 'toCall' | 'minTo' | 'maxTo'>): Preset[] {
  const unit = Math.max(1, state.config.smallBlind);
  const potAfterCall = state.potTotal + opts.toCall;
  let last = 0;
  const shares = POT_SHARES.map(([id, share, label]): Preset => {
    const amount = Math.round((state.currentHighBet + potAfterCall * share) / unit) * unit;
    if (amount >= opts.maxTo) return { id, label, amount: null, off: 'zu hoch' };
    if (Math.max(amount, opts.minTo) === last) return { id, label, amount: null, off: 'zu klein' };
    last = Math.max(amount, opts.minTo);
    return { id, label: amount < opts.minTo ? 'Minimum' : label, amount: last };
  });
  return [...shares, { id: 'allin', label: 'All-In', amount: opts.maxTo }];
}

/** Which of a seat's two cards are face-up for this viewer. */
export function visibleCardMask(seat: PublicSeatState, isMe: boolean): boolean[] {
  const cards = seat.holeCards;
  if (!cards) return [false, false];
  if (isMe) return cards.map(() => true);
  if (seat.shownCardIndices && seat.shownCardIndices.length > 0) {
    return cards.map((_, i) => seat.shownCardIndices!.includes(i));
  }
  return cards.map(() => true);
}

/**
 * Which of a seat's cards are tabled ("thrown onto the felt") right now: Show One / Show Both after a fold-win,
 * the all-in runout, or the showdown (every hand still live). Same answer for every viewer, the hero included.
 */
export function tabledCardMask(seat: PublicSeatState, street: PublicTableState['street']): boolean[] {
  const cards = seat.holeCards;
  if (!cards || !seat.hasCards) return [false, false];
  const shown = seat.shownCardIndices;
  if (shown && shown.length > 0) return [0, 1].map((i) => shown.includes(i) && Boolean(cards[i]));
  if (street === 'showdown' && seat.status !== 'folded') return [0, 1].map((i) => Boolean(cards[i]));
  return [false, false];
}

export function cardSrc(code: CardCode, colors: SuitColors): string {
  // Hearts and spades are the same in both.
  return `/assets/cards/${colors === 'classic' && /[DC]$/.test(code) ? 'classic' : '4color'}/${code}.svg`;
}
