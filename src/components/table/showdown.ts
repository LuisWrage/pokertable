import { evaluateHand } from '../../../shared/engine/pokerEngine';
import type { CardCode, PublicTableState } from '../../../shared/types/protocol';
import { getHeroHandHighlight } from '../../../shared/utils/handHighlight';
import type { CardLook } from './PtCard';

export interface ShowdownInfo {
  active: boolean;
  lit: ReadonlySet<CardCode>;
  /**
   * An opponent won the showdown while the hero still held cards: hero's strongest hand (white), the winner's
   * hand (red) and the cards both hands share (white + red double frame). Everything else dims.
   */
  compare?: { hero: ReadonlySet<CardCode>; opp: ReadonlySet<CardCode> };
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
function bestFive(cards: CardCode[]): CardCode[] {
  if (cards.length <= 5) return cards;
  const target = evaluateHand(cards).score;
  for (const combo of combinations(cards, 5)) {
    if (evaluateHand(combo).score === target) return combo;
  }
  return cards.slice(0, 5);
}

/** Which cards make the winners' best hands once a real showdown has happened. */
export function computeShowdown(state: PublicTableState, heroSeatIndex: number | null = null): ShowdownInfo {
  if (state.street !== 'showdown' && state.street !== 'waiting') return NONE;
  const log = state.lastHandLog;
  if (!log || log.winners.length === 0) return NONE;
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

  // Opponent beat the hero at showdown: compare both hands card by card.
  const hero = heroSeatIndex !== null ? state.seats[heroSeatIndex] ?? null : null;
  const heroWon = !!hero && winners.some((w) => w.playerId === hero.playerId);
  const heroHole = hero && hero.status !== 'folded' ? hero.holeCards?.filter(Boolean) ?? [] : [];
  if (hero && !heroWon && heroHole.length >= 2) {
    const top = winners[0];
    const winSeat = top ? state.seats.find((s) => s !== null && s.playerId === top.playerId) ?? null : null;
    const winHole = winSeat?.holeCards?.filter(Boolean) ?? [];
    const heroHand = getHeroHandHighlight(heroHole, board);
    const oppHand = winHole.length >= 2 ? getHeroHandHighlight(winHole, board) : null;
    if (heroHand && oppHand) {
      return { active: true, lit, compare: { hero: new Set(heroHand.highlightedCards), opp: new Set(oppHand.highlightedCards) } };
    }
  }
  return { active: true, lit };
}

export function lookFor(info: ShowdownInfo, code: CardCode): CardLook {
  if (!info.active) return 'normal';
  if (info.compare) {
    const h = info.compare.hero.has(code);
    const o = info.compare.opp.has(code);
    if (h && o) return 'sd-both';
    if (o) return 'sd-opp';
    if (h) return 'sd-hero';
    return 'dim';
  }
  return info.lit.has(code) ? 'lit' : 'dim';
}
