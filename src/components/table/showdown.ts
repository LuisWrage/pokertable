import { createContext } from 'react';
import { evaluateHand } from '../../../shared/engine/pokerEngine';
import type { CardCode, PublicTableState } from '../../../shared/types/protocol';
import { getHeroHandHighlight } from '../../../shared/utils/handHighlight';
import type { CardLook } from './PtCard';

export interface ShowdownInfo {
  active: boolean;
  lit: ReadonlySet<CardCode>;
  /** The own hand has won: its cards and its name in the engine's words. */
  own?: { cards: ReadonlySet<CardCode>; hand: string };
  /** Opponents took the pot: the cards of their hand (red) and its name in the engine's words. */
  opponent?: { cards: ReadonlySet<CardCode>; hand: string };
  /** Beside `opponent`: the own beaten hand, or for whoever is not in the hand the winners of the other pots (white). */
  other?: ReadonlySet<CardCode>;
  /** The winning cards in the order they rise: 0 is the first. */
  order?: ReadonlyMap<CardCode, number>;
}

/** That order for every card on the table (PtCard). */
export const WinOrder = createContext<ReadonlyMap<CardCode, number> | undefined>(undefined);

const NONE: ShowdownInfo = { active: false, lit: new Set<CardCode>() };

function combinations(cards: CardCode[], k: number): CardCode[][] {
  const out: CardCode[][] = [];
  const pick = (start: number, acc: CardCode[]): void => {
    if (acc.length === k) {
      out.push(acc.slice());
      return;
    }
    for (let i = start; i < cards.length; i++) {
      const c = cards[i];
      if (c === undefined) continue;
      acc.push(c);
      pick(i + 1, acc);
      acc.pop();
    }
  };
  pick(0, []);
  return out;
}

/** The five cards that make up the best hand of `cards` (brute force over all combinations). */
function bestFive(cards: CardCode[]): CardCode[] {
  if (cards.length <= 5) return cards;
  const target = evaluateHand(cards).score;
  for (const combo of combinations(cards, 5)) {
    if (evaluateHand(combo).score === target) return combo;
  }
  return cards.slice(0, 5);
}

/** First what the winners hold, each hand from its first card on, then their cards on the board from the left. */
function riseOrder(won: ReadonlySet<CardCode>, hands: CardCode[][], board: CardCode[]): Map<CardCode, number> {
  const held = hands.map((hand) => hand.filter((c) => won.has(c)));
  const first = Math.max(0, ...held.map((hand) => hand.length));
  return new Map([
    ...held.flatMap((hand) => hand.map((c, i): [CardCode, number] => [c, i])),
    ...board.filter((c) => won.has(c)).map((c, i): [CardCode, number] => [c, first + i]),
  ]);
}

/** Which cards make the winners' best hands once a real showdown has happened. */
export function computeShowdown(state: PublicTableState, heroSeatIndex: number | null = null): ShowdownInfo {
  if (state.street !== 'showdown' && state.street !== 'waiting') return NONE;
  const log = state.lastHandLog;
  // Until the result of this hand is shown, the log still holds the hand before.
  if (!log || log.handId !== state.handId || log.winners.length === 0) return NONE;
  if (!log.winners.some((w) => w.handName)) return NONE; // won without showdown
  const board = state.board.length >= 3 ? state.board : log.board;
  if (board.length < 3) return NONE;
  // The board came twice: what lies there is the second one, so only its winners count.
  const winners = log.twice ? log.winners.filter((w) => log.twice!.second.includes(w.playerId)) : log.winners;
  const lit = new Set<CardCode>();
  for (const w of winners) {
    const seat = state.seats.find((s) => s !== null && s.playerId === w.playerId) ?? null;
    const hole = seat?.holeCards;
    if (!hole || hole.length < 2) continue;
    const all = [...hole, ...board];
    if (all.length < 5) continue;
    try {
      for (const c of bestFive(all)) lit.add(c);
    } catch {
      /* evaluator refused: ignore this winner */
    }
  }
  if (lit.size === 0) return NONE;

  const handOf = (playerId: string | undefined) => {
    const seat = state.seats.find((s) => s !== null && s.playerId === playerId);
    const hole = seat && seat.status !== 'folded' ? seat.holeCards?.filter(Boolean) ?? [] : [];
    const made = hole.length >= 2 ? getHeroHandHighlight(hole, board) : null;
    return made ? { ...made, score: evaluateHand([...hole, ...board]).score } : null;
  };
  const heldBy = winners.map((w) => (state.seats.find((s) => s?.playerId === w.playerId)?.holeCards ?? []).filter((c): c is CardCode => !!c));
  const cardsOf = (list: Array<{ highlightedCards: CardCode[] }>) => new Set(list.flatMap((h) => h.highlightedCards));

  const heroId = heroSeatIndex !== null ? state.seats[heroSeatIndex]?.playerId : undefined;
  const mine = handOf(heroId);
  if (winners.some((w) => w.playerId === heroId)) return { active: true, lit, own: mine ? { cards: cardsOf([mine]), hand: mine.label } : undefined, order: riseOrder(lit, heldBy, board) };

  // Opponents won. The biggest share comes first in the log; whoever holds an equal hand won with it too.
  const hands = winners.map((w) => handOf(w.playerId)).filter((h) => h !== null);
  const top = hands[0];
  if (!top) return { active: true, lit };
  const won = cardsOf(hands.filter((h) => h.score === top.score));
  return {
    active: true,
    lit,
    opponent: { cards: won, hand: top.label },
    order: riseOrder(won, heldBy, board),
    other: cardsOf(mine ? [mine] : hands.filter((h) => h.score !== top.score)),
  };
}

export function lookFor(info: ShowdownInfo, code: CardCode): CardLook {
  if (!info.active) return 'normal';
  if (info.opponent) {
    const won = info.opponent.cards.has(code);
    const other = !!info.other?.has(code);
    if (won) return other ? 'sd-both' : 'sd-opp';
    return other ? 'sd-hero' : 'dim';
  }
  return info.lit.has(code) ? 'lit' : 'dim';
}
