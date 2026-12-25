/** How it stands between a player and one friend, from the hands both were dealt into. */
export interface Rivalry {
  /** Hands both got cards in. */
  hands: number;
  /** Hands both put chips in by choice, and this one won. */
  won: number;
  /** The same, won by the friend. */
  lost: number;
  /** The biggest pot among those, in big blinds. */
  potBb: number;
  /** This player won the biggest pot. */
  potMine: boolean;
}

export const NO_RIVALRY: Rivalry = { hands: 0, won: 0, lost: 0, potBb: 0, potMine: false };

export function addRivalry(a: Rivalry, b: Rivalry): Rivalry {
  const biggest = b.potBb > a.potBb ? b : a;
  return { hands: a.hands + b.hands, won: a.won + b.won, lost: a.lost + b.lost, potBb: biggest.potBb, potMine: biggest.potMine };
}
