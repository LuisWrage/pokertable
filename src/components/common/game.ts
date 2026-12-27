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
  id: string;
  /** What the amount is: its real share of the pot ("50 % Pot"), or "All-In". */
  label: string;
  /** Street total ("raise to"). */
  amount: number;
}

/**
 * Quick sizes: before the flop multiples of the bet to beat, afterwards shares of the pot, each rounded to whole small
 * blinds. The player reads the amount, so a size stands here only once: what the minimum or the stack makes equal to
 * another one is left out. The share is worked out from the amount shown (raise over the pot after the call).
 */
export function buildPresets(state: PublicTableState, opts: ActionOptions): Preset[] {
  const { smallBlind, bigBlind } = state.config;
  const high = state.currentHighBet;
  const potAfterCall = state.potTotal + opts.toCall;
  const sizes =
    state.street === 'preflop'
      ? [2.2, 2.5, 3].map((m) => ({ id: `x${m}`, total: Math.max(high, bigBlind) * m }))
      : [0.33, 0.5, 0.75, 1].map((p) => ({ id: p === 1 ? 'pot' : `p${p}`, total: high + potAfterCall * p }));
  const unit = Math.max(1, smallBlind);
  const out: Preset[] = [];
  for (const { id, total } of sizes) {
    const amount = clamp(Math.round(total / unit) * unit, opts.minTo, opts.maxTo);
    if (amount >= opts.maxTo || out.some((p) => p.amount === amount)) continue;
    out.push({ id, label: `${Math.round(((amount - high) / potAfterCall) * 100)}\u00A0% Pot`, amount });
  }
  out.push({ id: 'allin', label: 'All-In', amount: opts.maxTo });
  return out;
}

const SHARES: [share: number, word: string][] = [[1 / 3, '\u2153\u00A0Pot'], [1 / 2, '\u00BD\u00A0Pot'], [3 / 4, '\u00BE\u00A0Pot'], [1, 'Pot']];

/** The share of the pot in words: a real fraction by its sign ("½ Pot", "Pot"), to the chip; everything else in percent. */
export function potShare({ id, label, amount }: Preset, state: Pick<PublicTableState, 'potTotal' | 'currentHighBet'>, toCall: number): string {
  if (id === 'allin') return label;
  const pot = state.potTotal + toCall;
  const added = amount - state.currentHighBet;
  return SHARES.find(([share]) => Math.abs(added - share * pot) < 0.5)?.[1] ?? label;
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
