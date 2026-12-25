/**
 * The hand of the day: one situation, the same for everybody, with one answer that the odds decide. The spots are made
 * by scripts/build-daily-hands.ts, which works the chances out card by card.
 */
import type { HandReplay } from '../replay/handReplay';
import type { CardCode } from '../types/protocol';
import { dayNumber } from '../utils/germanTime';
import spots from './daily-spots.json';
import type { RangeId } from './ranges';

export type DailyKind = 'draw' | 'shove' | 'catch' | 'value';
export type DailyAnswer = 'fold' | 'call' | 'check' | 'bet';

/** One line of the generated file. */
export interface StoredSpot {
  kind: DailyKind;
  hole: CardCode[];
  board: CardCode[];
  /** Bet of the other player as a part of the pot; at `shove` their whole stack in big blinds. */
  size: number;
  /** What the other player holds. Absent at `catch`: there `have` is how often it is a bluff. */
  range?: RangeId;
  /** The own share of 100 such hands. */
  have: number;
}

export interface DailySpot extends StoredSpot {
  day: number;
  /** Who bets. */
  villain: string;
  options: readonly [DailyAnswer, DailyAnswer];
  best: DailyAnswer;
  /** The share of 100 from which on the second option is right. */
  need: number;
  /** Chips of the second option: what a Call costs, or how much a Bet puts in. */
  price: number;
  /** The way there; its last action is the one the player decides about. */
  replay: HandReplay;
}

const BB = 10;
const NAMES = ['Jonas', 'Mara', 'Emil', 'Luzie', 'Noah', 'Pia', 'Leo', 'Ida', 'Anton', 'Lina', 'Paul'];
const PLAYERS = 6;
const HERO = 0;
const VILLAIN = 4;
const HERO_STACK = 2000;
/** What each of the two has put in when the decision comes, by the number of open cards. The blinds folded. */
const PUT_IN: Record<number, number> = { 3: 30, 4: 70, 5: 170 };
const DEAD = 15;

const toFive = (chips: number): number => Math.round(chips / 5) * 5;

/** Chips of the bet, and what a Call or a Bet has to win at least. */
export function priceOf({ kind, board, size }: Pick<StoredSpot, 'kind' | 'board' | 'size'>): { price: number; need: number } {
  if (kind === 'shove') {
    const price = size * BB - BB;
    return { price, need: (100 * price) / (2 * size * BB + BB / 2) };
  }
  const pot = 2 * PUT_IN[board.length === 5 && kind === 'value' ? 4 : board.length] + DEAD;
  const price = toFive(pot * size);
  return { price, need: kind === 'value' ? 50 : (100 * price) / (pot + 2 * price) };
}

function replayOf({ kind, hole, board }: StoredSpot, price: number, names: readonly string[], day: number): HandReplay {
  type Action = HandReplay['actions'][number];
  const act = (seat: number, street: Action['street'], action: Action['action'], chips = 0): Action => ({ seat, street, action, chips });
  const both = (street: Action['street'], chips: number) => [act(VILLAIN, street, 'bet', chips), act(HERO, street, 'call', chips)];
  const base = { v: 1 as const, at: day, maxSeats: PLAYERS, sb: BB / 2, bb: BB, board, wins: [] };
  const seat = (i: number, stack: number) => ({ seat: i, name: i === HERO ? 'Du' : names[i - 1], stack, ...(i === HERO ? { cards: [...hole] } : {}) });
  const seats = (villain: number) => Array.from({ length: PLAYERS }, (_, i) => seat(i, i === HERO ? HERO_STACK : i === VILLAIN ? villain : 700 + ((day * 37 + i * 211) % 130) * 10));
  if (kind === 'shove') {
    return {
      ...base, dealer: 4, sbSeat: 5, bbSeat: 0, seats: seats(price + BB),
      actions: [...[1, 2, 3].map((i) => act(i, 'preflop', 'fold')), act(VILLAIN, 'preflop', 'allin', price + BB), act(5, 'preflop', 'fold'), act(HERO, 'preflop', 'call', price)],
    };
  }
  const street = ({ 3: 'flop', 4: 'turn', 5: 'river' } as const)[board.length as 3 | 4 | 5];
  const checked = kind === 'value';
  const before = PUT_IN[checked ? 4 : board.length];
  return {
    ...base, dealer: HERO, sbSeat: 1, bbSeat: 2, seats: seats(before + price + (kind === 'draw' ? 0 : 900)),
    actions: [
      act(3, 'preflop', 'fold'), act(VILLAIN, 'preflop', 'raise', 30), act(5, 'preflop', 'fold'), act(HERO, 'preflop', 'call', 30), act(1, 'preflop', 'fold'), act(2, 'preflop', 'fold'),
      ...(board.length > 3 ? both('flop', 40) : []),
      ...(board.length > 4 ? (checked ? [act(VILLAIN, 'turn', 'check'), act(HERO, 'turn', 'check')] : both('turn', 100)) : []),
      checked ? act(VILLAIN, street, 'check') : act(VILLAIN, street, kind === 'draw' ? 'allin' : 'bet', price),
      act(HERO, street, checked ? 'bet' : 'call', price),
    ],
  };
}

export function spotFrom(stored: StoredSpot, day: number): DailySpot {
  const { price, need } = priceOf(stored);
  const options = stored.kind === 'value' ? (['check', 'bet'] as const) : (['fold', 'call'] as const);
  const names = Array.from({ length: PLAYERS - 1 }, (_, i) => NAMES[(day + i) % NAMES.length]);
  return { ...stored, day, villain: names[VILLAIN - 1], options, best: options[stored.have > need ? 1 : 0], need, price, replay: replayOf(stored, price, names, day) };
}

export const DAILY_SPOTS = spots as readonly StoredSpot[];

/** The hand of a day (German time). */
export const spotOfDay = (day: number): DailySpot => spotFrom(DAILY_SPOTS[day % DAILY_SPOTS.length], day);
export const spotAt = (now: number): DailySpot => spotOfDay(dayNumber(now));

/** GET and POST /api/daily */
export interface DailyStanding {
  day: number;
  /** What this visitor chose, null: not yet. The rest is only told afterwards. */
  answer: DailyAnswer | null;
  /** How many were right, of how many: everybody, and the friends of the account. */
  all?: { right: number; of: number };
  friends?: { right: number; of: number };
}
