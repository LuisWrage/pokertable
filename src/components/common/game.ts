import type { CardCode, PublicSeatState, PublicTableState } from '../../types/protocol';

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

/** Raise multiple as shown on the quick sizes: decimal comma and a real multiplication sign ("2,2×", "3×"). */
export function multipleLabel(m: number): string {
  return `${String(m).replace('.', ',')}\u00D7`;
}

export interface Preset {
  id: string;
  label: string;
  amount: number;
}

export function buildPresets(state: PublicTableState, opts: ActionOptions): Preset[] {
  const bb = state.config.bigBlind;
  const out: Preset[] = [];
  const fit = (n: number) => clamp(Math.round(n), opts.minTo, opts.maxTo);
  if (state.street === 'preflop') {
    const base = state.currentHighBet > bb ? state.currentHighBet : bb;
    // German display ("2,2×"); id, amount and rounding are unchanged.
    for (const m of [2.2, 2.5, 3]) out.push({ id: `x${m}`, label: multipleLabel(m), amount: fit(base * m) });
  } else {
    const potAfterCall = state.potTotal + opts.toCall;
    for (const p of [0.33, 0.5, 0.75]) {
      out.push({ id: `p${p}`, label: `${Math.round(p * 100)}%`, amount: fit(state.currentHighBet + potAfterCall * p) });
    }
    out.push({ id: 'pot', label: 'Pot', amount: fit(state.currentHighBet + potAfterCall) });
  }
  out.push({ id: 'allin', label: 'All-In', amount: opts.maxTo });
  return out;
}

/**
 * The quick size to highlight for an amount. Several can resolve to the same amount (33 % and 50 % both = min bet):
 * the first one counts, except that the whole stack is always "All-In".
 */
export function presetFor(presets: Preset[], amount: number): string | undefined {
  const same = presets.filter((p) => p.amount === amount);
  return (same.find((p) => p.id === 'allin') ?? same[0])?.id;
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

export function cardSrc(code: CardCode): string {
  return `/assets/cards/4color/${code}.svg`;
}

export function chipBreakdown(amount: number): number[] {
  const denoms = [1000, 500, 100, 25, 5, 1];
  const out: number[] = [];
  let rest = Math.max(0, Math.floor(amount));
  for (const d of denoms) {
    const n = Math.min(Math.floor(rest / d), 4);
    rest -= Math.floor(rest / d) * d;
    for (let i = 0; i < n; i++) out.push(d);
  }
  return out.slice(0, 7);
}
