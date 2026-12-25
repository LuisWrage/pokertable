import { isPublicTable } from '../utils/tableCodes';
import type {
  CardCode,
  PublicSeatState,
  PublicTableState,
  Rank,
  Suit,
} from '../types/protocol';

const SUITS: Suit[] = ['S', 'H', 'D', 'C'];
const RANKS: Rank[] = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
const RANK_VALUE: Record<Rank, number> = {
  '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8,
  '9': 9, 'T': 10, 'J': 11, 'Q': 12, 'K': 13, 'A': 14,
};

export interface EvaluatedHand {
  /** Monotonically comparable integer score (higher always wins) */
  score: number;
  /** 0 = High Card ... 8 = Straight Flush */
  category: number;
  name: string;
  tiebreakers: number[];
}

export interface PotContribution {
  playerId: string;
  seatIndex: number;
  committed: number;
  folded: boolean;
}

export interface SidePot {
  amount: number;
  eligiblePlayerIds: string[];
}

export interface PayoutResult {
  playerId: string;
  amount: number;
}

/** Whole number in [0, bound), every value equally likely: draws from the uneven rest of the 32-bit range are repeated. */
function secureRandomBelow(bound: number, draw: Uint32Array<ArrayBuffer>): number {
  const limit = 2 ** 32 - (2 ** 32 % bound);
  do crypto.getRandomValues(draw);
  while (draw[0] >= limit);
  return draw[0] % bound;
}

/** Cryptographically unbiased Fisher-Yates shuffle (server-only!) */
export function createShuffledDeck(): CardCode[] {
  const deck: CardCode[] = [];
  for (const s of SUITS) {
    for (const r of RANKS) {
      deck.push(`${r}${s}`);
    }
  }
  const draw = new Uint32Array(1);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = secureRandomBelow(i + 1, draw);
    const tmp = deck[i];
    deck[i] = deck[j];
    deck[j] = tmp;
  }
  return deck;
}

/** Encode category + up to 5 tiebreakers in base-15 for exact integer comparison */
function encodeScore(category: number, tiebreakers: number[]): number {
  let score = category;
  for (let i = 0; i < 5; i++) {
    score = score * 15 + (tiebreakers[i] ?? 0);
  }
  return score;
}

function findHighestStraight(uniqueDescVals: number[]): number | null {
  const vals = [...uniqueDescVals];
  if (vals.includes(14)) vals.push(1); // Ace-low Wheel (A-2-3-4-5)
  let run = 1;
  for (let i = 1; i < vals.length; i++) {
    if (vals[i - 1] - 1 === vals[i]) {
      run += 1;
      if (run >= 5) return vals[i - 4]; // High card of straight (5 for Wheel)
    } else if (vals[i - 1] !== vals[i]) {
      run = 1;
    }
  }
  return null;
}

/**
 * Exact 5-to-7 card Texas Hold'em hand evaluator.
 * Handles Wheel Straights (A-2-3-4-5), Royal/Straight Flushes, Full Houses, and all Kickers.
 */
export function evaluateHand(cards: CardCode[]): EvaluatedHand {
  if (cards.length < 5) {
    throw new Error(`evaluateHand requires at least 5 cards, got ${cards.length}`);
  }

  const parsed = cards.map((c) => ({
    rank: RANK_VALUE[c[0] as Rank],
    suit: c[1] as Suit,
  }));

  // Group by suit for Flush / Straight Flush detection
  const bySuit: Record<Suit, number[]> = { S: [], H: [], D: [], C: [] };
  const rankCounts = new Map<number, number>();

  for (const p of parsed) {
    bySuit[p.suit].push(p.rank);
    rankCounts.set(p.rank, (rankCounts.get(p.rank) ?? 0) + 1);
  }

  let flushSuit: Suit | null = null;
  for (const s of SUITS) {
    if (bySuit[s].length >= 5) {
      flushSuit = s;
      bySuit[s].sort((a, b) => b - a);
      break;
    }
  }

  // 8: Straight Flush / Royal Flush
  if (flushSuit) {
    const sfHigh = findHighestStraight(bySuit[flushSuit]);
    if (sfHigh !== null) {
      return {
        category: 8,
        name: sfHigh === 14 ? 'Royal Flush' : 'Straight Flush',
        tiebreakers: [sfHigh],
        score: encodeScore(8, [sfHigh]),
      };
    }
  }

  // Sort rank groups by (count desc, rank desc)
  const groups = Array.from(rankCounts.entries()).sort(
    (a, b) => b[1] - a[1] || b[0] - a[0]
  );

  // 7: Four of a Kind
  if (groups[0][1] === 4) {
    const quadRank = groups[0][0];
    const kicker = Math.max(...groups.slice(1).map((g) => g[0]));
    return {
      category: 7,
      name: 'Four of a Kind',
      tiebreakers: [quadRank, kicker],
      score: encodeScore(7, [quadRank, kicker]),
    };
  }

  // 6: Full House (handles two trips as well!)
  if (groups[0][1] === 3 && groups.length >= 2 && groups[1][1] >= 2) {
    const tripRank = groups[0][0];
    const pairRank = groups[1][0];
    return {
      category: 6,
      name: 'Full House',
      tiebreakers: [tripRank, pairRank],
      score: encodeScore(6, [tripRank, pairRank]),
    };
  }

  // 5: Flush
  if (flushSuit) {
    const top5 = bySuit[flushSuit].slice(0, 5);
    return {
      category: 5,
      name: 'Flush',
      tiebreakers: top5,
      score: encodeScore(5, top5),
    };
  }

  // 4: Straight
  const uniqueDesc = Array.from(rankCounts.keys()).sort((a, b) => b - a);
  const straightHigh = findHighestStraight(uniqueDesc);
  if (straightHigh !== null) {
    return {
      category: 4,
      name: 'Straight',
      tiebreakers: [straightHigh],
      score: encodeScore(4, [straightHigh]),
    };
  }

  // 3: Three of a Kind
  if (groups[0][1] === 3) {
    const trip = groups[0][0];
    const kickers = groups.slice(1).map((g) => g[0]).slice(0, 2);
    return {
      category: 3,
      name: 'Three of a Kind',
      tiebreakers: [trip, ...kickers],
      score: encodeScore(3, [trip, ...kickers]),
    };
  }

  // 2: Two Pair
  if (groups[0][1] === 2 && groups.length >= 2 && groups[1][1] === 2) {
    const highPair = groups[0][0];
    const lowPair = groups[1][0];
    const kicker = Math.max(...groups.slice(2).map((g) => g[0]));
    return {
      category: 2,
      name: 'Two Pair',
      tiebreakers: [highPair, lowPair, kicker],
      score: encodeScore(2, [highPair, lowPair, kicker]),
    };
  }

  // 1: One Pair
  if (groups[0][1] === 2) {
    const pair = groups[0][0];
    const kickers = groups.slice(1).map((g) => g[0]).slice(0, 3);
    return {
      category: 1,
      name: 'One Pair',
      tiebreakers: [pair, ...kickers],
      score: encodeScore(1, [pair, ...kickers]),
    };
  }

  // 0: High Card
  const high5 = uniqueDesc.slice(0, 5);
  return {
    category: 0,
    name: 'High Card',
    tiebreakers: high5,
    score: encodeScore(0, high5),
  };
}

/**
 * Multi-way Main + Side Pot builder.
 * Handles arbitrary all-in levels and dead money from folded players.
 */
export function buildSidePots(contributions: PotContribution[]): SidePot[] {
  const positive = contributions.filter((c) => c.committed > 0);
  const levels = Array.from(new Set(positive.map((c) => c.committed))).sort((a, b) => a - b);

  const pots: SidePot[] = [];
  let prevLevel = 0;

  for (const level of levels) {
    const slice = level - prevLevel;
    let potAmount = 0;
    const eligible: string[] = [];

    for (const c of positive) {
      if (c.committed >= level) {
        potAmount += slice;
        if (!c.folded) eligible.push(c.playerId);
      } else if (c.committed > prevLevel) {
        potAmount += c.committed - prevLevel;
      }
    }

    if (potAmount > 0) {
      // Merge consecutive pots with identical eligible players (e.g., dead money only)
      const last = pots[pots.length - 1];
      if (
        last &&
        last.eligiblePlayerIds.length === eligible.length &&
        last.eligiblePlayerIds.every((id) => eligible.includes(id))
      ) {
        last.amount += potAmount;
      } else {
        pots.push({ amount: potAmount, eligiblePlayerIds: eligible });
      }
    }
    prevLevel = level;
  }

  return pots;
}

/** The pots of a hand: a slice nobody live can win (everyone in it folded) rolls down. */
export function potsOf(contributions: PotContribution[]): SidePot[] {
  const out: SidePot[] = [];
  for (const pot of buildSidePots(contributions)) {
    if (pot.eligiblePlayerIds.length === 0 && out.length > 0) out[out.length - 1].amount += pot.amount;
    else out.push(pot);
  }
  if (out.length > 1 && out[0].eligiblePlayerIds.length === 0) {
    out[1].amount += out[0].amount;
    out.shift();
  }
  return out;
}

/**
 * Distributes Main + Side Pots using exact Odd-Chip Rule:
 * Any remainder chips go 1-by-1 to winners in clockwise seat order starting left of dealerSeatIndex.
 */
export function distributeShowdownPots(
  pots: SidePot[],
  handScores: Map<string, number>,
  seatByPlayer: Map<string, number>,
  dealerSeatIndex: number,
  maxSeats: number,
  onShare?: (potNo: number, playerId: string, chips: number) => void
): PayoutResult[] {
  const totals = new Map<string, number>();

  for (const [potNo, pot] of pots.entries()) {
    if (pot.eligiblePlayerIds.length === 0) continue;

    let bestScore = -1;
    let winners: string[] = [];

    for (const pid of pot.eligiblePlayerIds) {
      const score = handScores.get(pid) ?? -1;
      if (score > bestScore) {
        bestScore = score;
        winners = [pid];
      } else if (score === bestScore) {
        winners.push(pid);
      }
    }

    // Sort winners clockwise starting immediately left of Dealer Button
    winners.sort((a, b) => {
      const distA = ((seatByPlayer.get(a) ?? 0) - dealerSeatIndex - 1 + maxSeats * 2) % maxSeats;
      const distB = ((seatByPlayer.get(b) ?? 0) - dealerSeatIndex - 1 + maxSeats * 2) % maxSeats;
      return distA - distB;
    });

    const baseShare = Math.floor(pot.amount / winners.length);
    let remainder = pot.amount % winners.length;

    for (const pid of winners) {
      const extra = remainder > 0 ? 1 : 0;
      if (remainder > 0) remainder -= 1;
      if (baseShare + extra > 0) onShare?.(potNo, pid, baseShare + extra);
      totals.set(pid, (totals.get(pid) ?? 0) + baseShare + extra);
    }
  }

  return Array.from(totals.entries()).map(([playerId, amount]) => ({ playerId, amount }));
}

/**
 * Short All-In & Min-Raise Rule:
 * Returns whether a bet/all-in re-opens betting for players who already acted this street,
 * and computes the next valid minRaiseTo amount.
 */
export function evaluateRaiseLegality(params: {
  currentHighBet: number;
  lastFullRaiseSize: number;
  bigBlind: number;
  newTotalBet: number;
  isAllIn: boolean;
}): {
  isValid: boolean;
  reopensAction: boolean;
  nextHighBet: number;
  nextLastFullRaiseSize: number;
  nextMinRaiseTo: number;
} {
  const { currentHighBet, lastFullRaiseSize, bigBlind, newTotalBet, isAllIn } = params;
  const minIncrement = Math.max(lastFullRaiseSize, bigBlind);
  const raiseDelta = newTotalBet - currentHighBet;

  if (raiseDelta <= 0) {
    return {
      isValid: isAllIn || newTotalBet === currentHighBet,
      reopensAction: false,
      nextHighBet: currentHighBet,
      nextLastFullRaiseSize: minIncrement,
      nextMinRaiseTo: currentHighBet + minIncrement,
    };
  }

  const isFullRaise = raiseDelta >= minIncrement;
  if (!isFullRaise && !isAllIn) {
    // Non-all-in raise below min-raise is illegal
    return {
      isValid: false,
      reopensAction: false,
      nextHighBet: currentHighBet,
      nextLastFullRaiseSize: minIncrement,
      nextMinRaiseTo: currentHighBet + minIncrement,
    };
  }

  const nextLastFullRaiseSize = isFullRaise ? raiseDelta : minIncrement;
  return {
    isValid: true,
    // CRITICAL POKER RULE: Short all-in smaller than a full raise does NOT reopen action!
    reopensAction: isFullRaise,
    nextHighBet: newTotalBet,
    nextLastFullRaiseSize,
    nextMinRaiseTo: newTotalBet + nextLastFullRaiseSize,
  };
}

/**
 * Computes exact SB, BB, and first-to-act seats for both Heads-Up (2 players) and 3–9 ring games.
 */
export function computeBlindAndFirstActorSeats(
  occupiedActiveSeats: number[],
  dealerSeatIndex: number
): { sbSeat: number; bbSeat: number; preflopFirstSeat: number; postflopFirstSeat: number } {
  const sorted = [...occupiedActiveSeats].sort((a, b) => a - b);
  const count = sorted.length;
  if (count < 2) throw new Error('Need at least 2 active players to start a hand');

  const dPos = sorted.indexOf(dealerSeatIndex);
  if (dPos === -1) throw new Error('Dealer seat must be among active seats');

  const next = (offset: number) => sorted[(dPos + offset) % count];

  if (count === 2) {
    // Official Heads-Up rule: Dealer Button IS Small Blind, acts first preflop & second postflop!
    const sbSeat = sorted[dPos];
    const bbSeat = next(1);
    return { sbSeat, bbSeat, preflopFirstSeat: sbSeat, postflopFirstSeat: bbSeat };
  }

  const sbSeat = next(1);
  const bbSeat = next(2);
  const preflopFirstSeat = next(3);
  const postflopFirstSeat = sbSeat;
  return { sbSeat, bbSeat, preflopFirstSeat, postflopFirstSeat };
}

/**
 * Idempotency Guard: Prevents double-click or network-retry actions from hitting the wrong street/turn.
 */
export function isActionIdempotentValid(
  expectedHandId: string,
  expectedActionSeq: number,
  incomingHandId: string,
  incomingActionSeq: number
): boolean {
  return expectedHandId === incomingHandId && expectedActionSeq === incomingActionSeq;
}

/**
 * STRICT ANTI-CHEAT FILTER:
 * Strips every opponent's hidden hole cards BEFORE serializing state over WebSocket.
 */
export interface ServerSeatState extends PublicSeatState {
  serverHoleCards: CardCode[] | null;
}

/**
 * Rabbit hunt for a hand that is ALREADY over: the community cards that would have come, read from the hand's
 * remaining deck in exactly the regular deal order (one burn card before the flop, the turn and the river).
 * Pure: never mutates `remainingDeck`, never touches pots, winners or the real board.
 */
export function drawRabbitHuntCards(remainingDeck: readonly CardCode[], boardLength: number): CardCode[] {
  if (boardLength >= 5 || boardLength < 0) return [];
  const deck = [...remainingDeck];
  const out: CardCode[] = [];
  const take = (): CardCode => {
    const card = deck.shift();
    if (!card) throw new Error('Deck exhausted');
    return card;
  };
  let len = boardLength;
  while (len < 5) {
    take(); // burn
    const n = len === 0 ? 3 : 1;
    for (let i = 0; i < n; i++) out.push(take());
    len += n;
  }
  return out;
}

export interface ServerTableState extends Omit<PublicTableState, 'seats'> {
  seats: Array<ServerSeatState | null>;
  deck: CardCode[]; // Never sent to any client!
}

export function sanitizeStateForPlayer(
  serverState: ServerTableState,
  viewerPlayerId: string | null
): PublicTableState {
  const mixed = serverState.config.mode === 'competitive' || isPublicTable(serverState);
  const isShowdown = serverState.street === 'showdown';

  const sanitizedSeats: Array<PublicSeatState | null> = serverState.seats.map((seat) => {
    if (!seat) return null;
    const { serverHoleCards, ...publicRest } = seat;
    if (seat.playerId !== viewerPlayerId) delete publicRest.reserveUsed;
    if (mixed) {
      delete publicRest.isBot;
      delete publicRest.isSimulatedOpponent;
      delete publicRest.reservedForPlayerId;
    }

    let visibleCards: CardCode[] | null = null;
    if (serverHoleCards) {
      if (viewerPlayerId && seat.playerId === viewerPlayerId) {
        visibleCards = [...serverHoleCards];
      } else if (isShowdown && seat.status !== 'folded') {
        visibleCards = [...serverHoleCards];
      } else if (seat.shownCardIndices && seat.shownCardIndices.length > 0) {
        // Show One / Show Both voluntary reveal
        visibleCards = serverHoleCards.map((c, idx) =>
          seat.shownCardIndices!.includes(idx) ? c : ('' as CardCode)
        );
      }
    }

    return {
      ...publicRest,
      hasCards: Boolean(serverHoleCards && serverHoleCards.length > 0),
      holeCards: visibleCards,
      ...(serverHoleCards?.length === 3 ? { threeCards: true as const } : {}),
    };
  });

  const { deck: _strippedDeck, seats: _rawSeats, ...rest } = serverState;
  return {
    ...rest,
    ...(mixed ? { ledger: serverState.ledger.map(({isBot, isSimulatedOpponent, ...row}) => row) } : {}),
    seats: sanitizedSeats,
  };
}
