import { evaluateHand } from '../../engine/pokerEngine';
import type { CardCode, PublicTableState } from '../../types/protocol';
import type { CardLook } from './PtCard';

export interface ShowdownInfo {
  active: boolean;
  lit: ReadonlySet<CardCode>;
}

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
export function bestFive(cards: CardCode[]): CardCode[] {
  if (cards.length <= 5) return cards;
  const target = evaluateHand(cards).score;
  for (const combo of combinations(cards, 5)) {
    if (evaluateHand(combo).score === target) return combo;
  }
  return cards.slice(0, 5);
}

/** Which cards make the winners' best hands once a real showdown has happened. */
export function computeShowdown(state: PublicTableState): ShowdownInfo {
  if (state.street !== 'showdown' && state.street !== 'waiting') return NONE;
  const log = state.lastHandLog;
  if (!log || log.winners.length === 0) return NONE;
  if (!log.winners.some((w) => w.handName)) return NONE; // won without showdown
  const board = state.board.length >= 3 ? state.board : log.board;
  if (board.length < 3) return NONE;
  const lit = new Set<CardCode>();
  for (const w of log.winners) {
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
  return lit.size > 0 ? { active: true, lit } : NONE;
}

export function lookFor(info: ShowdownInfo, code: CardCode): CardLook {
  if (!info.active) return 'normal';
  return info.lit.has(code) ? 'lit' : 'dim';
}
