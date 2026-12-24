import type { CardCode, Rank, Suit } from '../types/protocol';

/**
 * Hero hand readout: best made hand from hole cards + board (2..7 cards) and exactly the cards that
 * form it (kickers excluded). Pure and deterministic: no engine state, no randomness.
 */
export interface HandHighlightResult {
  /** "High Card", "Pair", "Two Pair", "Three of a Kind", "Straight", "Flush", "Full House", "Four of a Kind", "Straight Flush", "Royal Flush" */
  label: string;
  /** Compact detail, e.g. "Kings", "Aces & Tens", "Ace-high", "Kings full of Fours". */
  detail?: string;
  /**
   * Exactly the cards (from holeCards + board) that form this hand, highest first as they form it.
   * High Card: the five strongest cards (preflop: both hole cards).
   */
  highlightedCards: CardCode[];
  /** High Card only: the single highest card (on a rank tie a hero hole card wins over a board card). */
  featuredCard?: CardCode;
}

export type HandLabel =
  | 'High Card'
  | 'Pair'
  | 'Two Pair'
  | 'Three of a Kind'
  | 'Straight'
  | 'Flush'
  | 'Full House'
  | 'Four of a Kind'
  | 'Straight Flush'
  | 'Royal Flush';

const RANK_VALUE: Record<Rank, number> = {
  '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, T: 10, J: 11, Q: 12, K: 13, A: 14,
};
/** Tie-break between equal ranks so the output order never depends on input order. */
const SUIT_ORDER: Record<Suit, number> = { S: 0, H: 1, D: 2, C: 3 };

const NAME: Record<number, string> = {
  2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five', 6: 'Six', 7: 'Seven', 8: 'Eight', 9: 'Nine', 10: 'Ten',
  11: 'Jack', 12: 'Queen', 13: 'King', 14: 'Ace',
};
const PLURAL: Record<number, string> = {
  2: 'Twos', 3: 'Threes', 4: 'Fours', 5: 'Fives', 6: 'Sixes', 7: 'Sevens', 8: 'Eights', 9: 'Nines', 10: 'Tens',
  11: 'Jacks', 12: 'Queens', 13: 'Kings', 14: 'Aces',
};

interface Parsed {
  code: CardCode;
  rank: number;
  suit: Suit;
}

/** Rank value 2..14 of a card code (`T` = 10, `A` = 14). */
export function cardRank(code: CardCode): number {
  return RANK_VALUE[code[0] as Rank] ?? 0;
}

const byRankThenSuit = (a: Parsed, b: Parsed) => b.rank - a.rank || SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
const high = (rank: number) => `${NAME[rank]}-high`;
const plural = (rank: number) => PLURAL[rank] ?? String(rank);

/** Highest straight among `cards` (any suits), one card per rank, top card first; wheel ends with the ace. */
function bestStraight(cards: Parsed[]): Parsed[] | null {
  const firstOfRank = new Map<number, Parsed>();
  for (const c of cards) if (!firstOfRank.has(c.rank)) firstOfRank.set(c.rank, c); // cards are pre-sorted
  for (let top = 14; top >= 5; top--) {
    const run: Parsed[] = [];
    for (let r = top; r > top - 5; r--) {
      const c = firstOfRank.get(r === 1 ? 14 : r);
      if (!c) break;
      run.push(c);
    }
    if (run.length === 5) return run;
  }
  return null;
}

function result(label: HandLabel, cards: Parsed[], detail?: string): HandHighlightResult {
  const out: HandHighlightResult = { label, highlightedCards: cards.map((c) => c.code) };
  if (detail) out.detail = detail;
  return out;
}

/**
 * Best hand the hero holds right now. Works preflop (2 cards: pocket pair or high card) through the river (7 cards).
 * Returns null when the hero has no hole cards.
 */
export function getHeroHandHighlight(holeCards: CardCode[], board: CardCode[]): HandHighlightResult | null {
  if (!holeCards || holeCards.length === 0) return null;
  const seen = new Set<CardCode>();
  const hole = new Set<CardCode>(holeCards);
  const cards: Parsed[] = [];
  for (const code of [...holeCards, ...(board ?? [])]) {
    if (seen.has(code) || cardRank(code) === 0) continue;
    seen.add(code);
    cards.push({ code, rank: cardRank(code), suit: code[1] as Suit });
  }
  if (cards.length === 0) return null;
  cards.sort(byRankThenSuit);

  // Flush suit (with at most 7 cards only one suit can reach five).
  const bySuit = new Map<Suit, Parsed[]>();
  for (const c of cards) bySuit.set(c.suit, [...(bySuit.get(c.suit) ?? []), c]);
  const flushCards = [...bySuit.values()].find((list) => list.length >= 5) ?? null;

  if (flushCards) {
    const sf = bestStraight(flushCards);
    if (sf) {
      const top = sf[0]?.rank ?? 0;
      return top === 14 ? result('Royal Flush', sf) : result('Straight Flush', sf, high(top));
    }
  }

  // Rank groups: biggest group first, then higher rank.
  const byRank = new Map<number, Parsed[]>();
  for (const c of cards) byRank.set(c.rank, [...(byRank.get(c.rank) ?? []), c]);
  const groups = [...byRank.values()].sort((a, b) => b.length - a.length || (b[0]?.rank ?? 0) - (a[0]?.rank ?? 0));
  const quads = groups.find((g) => g.length === 4);
  if (quads) return result('Four of a Kind', quads, plural(quads[0]!.rank));

  const trips = groups.filter((g) => g.length === 3);
  const pairs = groups.filter((g) => g.length === 2);
  const topTrips = trips[0];
  if (topTrips) {
    // Second set of trips counts as the pair; otherwise the highest pair.
    const fillers = [...trips.slice(1), ...pairs].sort((a, b) => (b[0]?.rank ?? 0) - (a[0]?.rank ?? 0));
    const fill = fillers[0];
    if (fill) {
      return result('Full House', [...topTrips, ...fill.slice(0, 2)], `${plural(topTrips[0]!.rank)} full of ${plural(fill[0]!.rank)}`);
    }
  }

  if (flushCards) {
    const five = flushCards.slice(0, 5);
    return result('Flush', five, high(five[0]!.rank));
  }

  const straight = bestStraight(cards);
  if (straight) return result('Straight', straight, high(straight[0]!.rank));

  if (topTrips) return result('Three of a Kind', topTrips, plural(topTrips[0]!.rank));

  const [p1, p2] = pairs;
  if (p1 && p2) return result('Two Pair', [...p1, ...p2], `${plural(p1[0]!.rank)} & ${plural(p2[0]!.rank)}`);
  if (p1) return result('Pair', p1, plural(p1[0]!.rank));

  // High Card: the five strongest cards; the featured card is the highest one (hole card first on a rank tie).
  const five = cards.slice(0, 5);
  const topRank = five[0]!.rank;
  const featured = five.find((c) => c.rank === topRank && hole.has(c.code)) ?? five[0]!;
  const out = result('High Card', five, high(topRank));
  out.featuredCard = featured.code;
  return out;
}
