import type { CardCode } from '../types/protocol';
import { netOf } from './handMoment';
import type { HandReplay } from './handReplay';

/** The last call of a player who then lost at the showdown: everything it takes to say whether it was right. */
export interface LostCall {
  hole: CardCode[];
  /** The open cards at that moment. */
  board: CardCode[];
  /** Whoever showed cards at the end. */
  others: Array<{ name: string; hole: CardCode[] }>;
  /** Share of the pot the call had to pay, in percent: so often it had to win. */
  need: number;
}

/** Below this nobody has to think (as in decision.ts). */
const LEAST_BB = 4;
const OPEN_CARDS = { preflop: 0, flop: 3, turn: 4, river: 5 } as const;

/** Null: won, out before the end, not a call, or a side pot makes the price another one for everybody. */
export function lostCallOf(r: HandReplay): LostCall | null {
  if (netOf(r) >= 0) return null;
  const mine = r.seats.find((s) => s.seat === 0);
  const hole = mine?.cards?.filter((c) => c !== null);
  if (hole?.length !== 2) return null;

  const paid = new Map(r.seats.map((s) => [s.seat, Math.min(s.stack, s.seat === r.sbSeat ? r.sb : s.seat === r.bbSeat ? r.bb : 0)]));
  let call: Pick<LostCall, 'board' | 'need'> & { total: number } | null = null;
  for (const a of r.actions) {
    const total = paid.get(a.seat)! + a.chips;
    paid.set(a.seat, total);
    if (a.seat !== 0 || a.action === 'check') continue;
    const highest = Math.max(...[...paid].flatMap(([seat, chips]) => (seat === 0 ? [] : chips)));
    const calls = a.action !== 'fold' && total <= highest && a.chips >= LEAST_BB * r.bb;
    const pot = [...paid.values()].reduce((sum, chips) => sum + Math.min(chips, total), 0);
    call = calls ? { board: r.board.slice(0, OPEN_CARDS[a.street]), need: (100 * a.chips) / pot, total } : null;
  }
  const shown = r.seats.filter((s) => s.seat !== 0 && s.open === 'showdown');
  if (!call || shown.length === 0 || shown.some((s) => paid.get(s.seat)! < call.total)) return null;
  const others = shown.map((s) => ({ name: s.name, hole: (s.cards ?? []).filter((c) => c !== null) }));
  return { hole, board: call.board, others, need: call.need };
}
