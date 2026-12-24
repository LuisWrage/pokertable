import { useRef } from 'react';
import { diffSeatActions } from '../hooks/useSeatActionEvents';
import type { ChipSkinId } from '../../shared/cosmetics/loadout';
import type { PublicTableState } from '../../shared/types/protocol';
import {
  addChips,
  chipsIn,
  countChips,
  splitChips,
  tableChips,
  takeChips,
  valueOf,
  withoutChips,
  type ChipColumn,
  type ChipCount,
  type ChipDenomination,
} from './chipBreakdown';

/**
 * Which chips lie where in the running hand. The server only sends amounts; this book turns every action into
 * counted chips and from then on only moves them: stack -> bet -> pot -> winner. A chip therefore keeps its colour
 * on the whole way, five red ones never turn into a green one.
 *
 * A bet is kept per amount it has had, because the table shows an earlier amount while chips are in the air
 * (`betHold` in ChipFlightLayer). An amount the book does not know (joined mid-hand, reconnect) is
 * counted from the table's chip values.
 */
export interface Pile {
  total: number;
  chips: ChipCount;
  /** The chips at every amount this pile has had. */
  at: Record<number, ChipCount>;
}

export interface ChipLedger {
  set: ChipDenomination[];
  /** Street bets by seat. */
  bets: Record<number, Pile>;
  /** The bets of the last sweep, as they left for the pot. */
  swept: Record<number, Pile>;
  /** The collected pot, and the same with the uncalled chips that are about to fly back (null: nothing goes back). */
  pot: ChipCount;
  potWithReturn: ChipCount | null;
  /** Chips of the latest action per seat, the uncalled chips on their way back, the shares of the winners. */
  moved: Record<number, ChipCount>;
  returned: Record<number, ChipCount>;
  won: Record<string, ChipCount>;
  /** Chip set of every seat of this hand; it stays known when the player leaves before the chips are swept. */
  skins: Record<number, ChipSkinId | undefined>;
  /** Who has put the most into this hand. On equal amounts it stays with whoever was there first: the raiser, not the callers. */
  lead: { playerId: string; seatIndex: number; amount: number } | null;
  /** Chip set of the collected pot: the one of the leader when the last bets were swept. */
  potSkin: ChipSkinId | undefined;
}

export interface LedgerSource {
  /** The stack in front of a seat: its colours are what this seat bets with, and an all-in pushes all of it. */
  stackPile: (seatIndex: number, stack: number) => ChipColumn[];
  /** Chips the hero picked by hand (staged or dragged) for the action that is about to be echoed. */
  own?: { seatIndex: number; amount: number; chips: ChipCount } | null;
}

const EMPTY: Pile = { total: 0, chips: {}, at: {} };
const grown = (p: Pile, total: number, chips: ChipCount): Pile => ({ total, chips, at: { ...p.at, [total]: chips } });

function leaderOf(before: ChipLedger['lead'], next: PublicTableState): ChipLedger['lead'] {
  let lead = before;
  for (const s of next.seats) {
    if (s && s.totalCommitted > (lead?.amount ?? 0)) lead = { playerId: s.playerId, seatIndex: s.seatIndex, amount: s.totalCommitted };
  }
  return lead;
}

const collectedOf = (s: PublicTableState): number => Math.max(0, s.potTotal - s.seats.reduce((sum, x) => sum + (x ? x.currentBet : 0), 0));

/** The book after `next`, given the book after `prev` (null: nothing known yet). */
export function nextLedger(book: ChipLedger | null, prev: PublicTableState | null, next: PublicTableState, src: LedgerSource): ChipLedger {
  const set = tableChips(next.config.smallBlind, next.config.bigBlind);
  const kindsOf = (seatIndex: number, stack: number) => src.stackPile(seatIndex, stack).map((c) => c.denomination);
  const pay = (seatIndex: number, amount: number, stackBefore: number, onTop: ChipCount): ChipCount => {
    if (src.own && src.own.seatIndex === seatIndex && src.own.amount === amount) return src.own.chips;
    if (amount >= stackBefore) return chipsIn(src.stackPile(seatIndex, stackBefore));
    return countChips(amount, kindsOf(seatIndex, stackBefore), onTop);
  };
  const collected = collectedOf(next);

  if (!book || !prev || prev.roomCode !== next.roomCode || prev.handId !== next.handId) {
    const bets: Record<number, Pile> = {};
    const moved: Record<number, ChipCount> = {};
    const skins = Object.fromEntries(next.seats.flatMap((s) => (s ? [[s.seatIndex, s.chips]] : [])));
    const lead = leaderOf(null, next);
    for (const s of next.seats) {
      if (!s || s.currentBet <= 0) continue;
      moved[s.seatIndex] = pay(s.seatIndex, s.currentBet, s.stack + s.currentBet, {});
      bets[s.seatIndex] = grown(EMPTY, s.currentBet, moved[s.seatIndex]!);
    }
    return { set, bets, swept: {}, pot: countChips(collected, set), potWithReturn: null, moved, returned: {}, won: {}, skins, lead, potSkin: lead ? skins[lead.seatIndex] : undefined };
  }

  const bets = { ...book.bets };
  const moved: Record<number, ChipCount> = {};
  const returned: Record<number, ChipCount> = {};
  const won: Record<string, ChipCount> = {};
  let { swept, pot, potSkin } = book;
  const skins = { ...book.skins };
  for (const s of next.seats) if (s) skins[s.seatIndex] = s.chips;
  const lead = leaderOf(book.lead, next);
  const events = diffSeatActions(prev, next);

  for (const ev of events) {
    if (ev.amount <= 0 || ev.kind === 'collect' || ev.kind === 'return' || ev.kind === 'win') continue;
    const old = bets[ev.seatIndex] ?? EMPTY;
    const chips = pay(ev.seatIndex, ev.amount, ev.stackBefore, old.chips);
    moved[ev.seatIndex] = chips;
    bets[ev.seatIndex] = grown(old, (prev.seats[ev.seatIndex]?.currentBet ?? 0) + ev.amount, addChips(old.chips, chips));
  }

  const sweeps = events.filter((ev) => ev.kind === 'collect');
  if (sweeps.length > 0) {
    swept = {};
    for (const ev of sweeps) {
      const pile = bets[ev.seatIndex] ?? grown(EMPTY, ev.amount, countChips(ev.amount, set));
      swept[ev.seatIndex] = pile;
      pot = addChips(pot, pile.chips);
      delete bets[ev.seatIndex];
    }
  }
  if (sweeps.length > 0 || collected > collectedOf(prev)) potSkin = lead ? skins[lead.seatIndex] : undefined;
  // Whatever the events do not explain (a player left, a missed snapshot) follows the amounts of the server.
  for (const key of Object.keys(bets)) {
    const i = Number(key);
    const seat = next.seats[i];
    if (seat && seat.currentBet > 0 && seat.playerId === prev.seats[i]?.playerId) continue;
    pot = addChips(pot, bets[i]!.chips);
    delete bets[i];
  }
  for (const s of next.seats) {
    if (!s || s.currentBet <= 0) continue;
    const have = bets[s.seatIndex] ?? EMPTY;
    if (have.total === s.currentBet) continue;
    const more = s.currentBet - have.total;
    bets[s.seatIndex] = more > 0
      ? grown(have, s.currentBet, addChips(have.chips, countChips(more, kindsOf(s.seatIndex, s.stack + more), have.chips)))
      : grown(EMPTY, s.currentBet, countChips(s.currentBet, set));
  }

  const back = events.find((ev) => ev.kind === 'return');
  const wins = events.filter((ev) => ev.kind === 'win');
  if (collected <= 0 && wins.length === 0 && sweeps.length === 0) pot = {};
  else if (collected > 0 && valueOf(pot) === 0) pot = countChips(collected + (back?.amount ?? 0), set);
  let potWithReturn: ChipCount | null = null;
  if (back) {
    // The unmatched top leaves the pot in the owner's own chips.
    potWithReturn = pot;
    const own = swept[back.seatIndex];
    const taken = own ? takeChips(own.chips, (back.amount / Math.max(1, own.total)) * valueOf(own.chips)) : {};
    returned[back.seatIndex] = valueOf(taken) > 0 ? taken : countChips(back.amount, kindsOf(back.seatIndex, back.stackBefore + back.amount));
    pot = withoutChips(pot, taken);
  }
  const shares = splitChips(pot, wins.map((ev) => ev.amount));
  wins.forEach((ev, i) => {
    won[ev.playerId] = shares[i]!;
  });
  return { set, bets, swept, pot, potWithReturn, moved, returned, won, skins, lead, potSkin };
}

/** The chips of a bet that shows `amount`. */
export const chipsAt = (book: ChipLedger, pile: Pile | undefined, amount: number): ChipCount =>
  amount <= 0 ? {} : pile?.at[amount] ?? countChips(amount, book.set);

/** The book of the running hand; decided while rendering, so a pile never shows for one frame in other colours. */
export function useChipLedger(state: PublicTableState, src: LedgerSource): ChipLedger {
  const ref = useRef<{ state: PublicTableState; book: ChipLedger } | null>(null);
  if (ref.current?.state !== state) {
    ref.current = { state, book: nextLedger(ref.current?.book ?? null, ref.current?.state ?? null, state, src) };
  }
  return ref.current!.book;
}
