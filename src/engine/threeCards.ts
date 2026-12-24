import type { CardCode } from '../types/protocol';
import { classifyStartingHand, type PreflopTier } from './botBrain';

const TIER: Record<PreflopTier, number> = { premium: 4, strong: 3, playable: 2, marginal: 1, trash: 0 };
const RANKS = '23456789TJQKA';

/** Three-card hand: index of the card whose loss leaves the best two. Bots play it, and so does the clock. */
export function weakestOfThree(cards: readonly CardCode[]): number {
  let drop = 0;
  let best = -1;
  cards.forEach((_, i) => {
    const [a, b] = cards.filter((_c, k) => k !== i) as [CardCode, CardCode];
    const [hi, lo] = [RANKS.indexOf(a[0]!), RANKS.indexOf(b[0]!)].sort((x, y) => y - x) as [number, number];
    // The class of the hand first, then the higher cards; a shared suit breaks a tie.
    const worth = TIER[classifyStartingHand([a, b])] * 1000 + hi * 20 + lo * 2 + Number(a[1] === b[1]);
    if (worth > best) {
      best = worth;
      drop = i;
    }
  });
  return drop;
}
