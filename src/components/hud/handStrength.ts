import { evaluateHand } from '../../engine/pokerEngine';
import type { CardCode, Rank } from '../../types/protocol';

const RANK_VALUE: Record<Rank, number> = {
  '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, T: 10, J: 11, Q: 12, K: 13, A: 14,
};

const SINGULAR: Record<number, string> = {
  2: 'Zwei', 3: 'Drei', 4: 'Vier', 5: 'Fünf', 6: 'Sechs', 7: 'Sieben', 8: 'Acht', 9: 'Neun', 10: 'Zehn',
  11: 'Bube', 12: 'Dame', 13: 'König', 14: 'Ass',
};

const PLURAL: Record<number, string> = {
  2: 'Zweien', 3: 'Dreien', 4: 'Vieren', 5: 'Fünfen', 6: 'Sechsen', 7: 'Siebenen', 8: 'Achten', 9: 'Neunen',
  10: 'Zehnen', 11: 'Buben', 12: 'Damen', 13: 'Könige', 14: 'Asse',
};

const STRAIGHT_TO: Record<number, string> = {
  5: 'zur Fünf', 6: 'zur Sechs', 7: 'zur Sieben', 8: 'zur Acht', 9: 'zur Neun', 10: 'zur Zehn',
  11: 'zum Buben', 12: 'zur Dame', 13: 'zum König', 14: 'zum Ass',
};

const rankOf = (c: CardCode): number => RANK_VALUE[c[0] as Rank];
const suitOf = (c: CardCode): string => c[1] ?? '';
const sing = (v: number): string => SINGULAR[v] ?? String(v);
const plur = (v: number): string => PLURAL[v] ?? String(v);

function hasStraight(ranks: Set<number>): boolean {
  const s = new Set(ranks);
  if (s.has(14)) s.add(1);
  for (let low = 1; low <= 10; low++) {
    let ok = true;
    for (let k = 0; k < 5; k++) {
      if (!s.has(low + k)) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

function drawSuffix(hole: CardCode[], board: CardCode[], category: number): string | null {
  if (board.length < 3 || board.length > 4) return null;
  if (category < 5) {
    const counts = new Map<string, number>();
    for (const c of [...hole, ...board]) counts.set(suitOf(c), (counts.get(suitOf(c)) ?? 0) + 1);
    for (const [suit, n] of counts) {
      if (n === 4 && hole.some((c) => suitOf(c) === suit)) return 'Flush-Draw';
    }
  }
  if (category < 4) {
    const all = new Set([...hole, ...board].map(rankOf));
    const boardRanks = new Set(board.map(rankOf));
    for (let r = 2; r <= 14; r++) {
      if (all.has(r)) continue;
      const withR = new Set(all).add(r);
      if (hasStraight(withR) && !hasStraight(new Set(boardRanks).add(r))) return 'Straßen-Draw';
    }
  }
  return null;
}

/**
 * German hero hand-strength caption. Preflop: only pocket pairs. From the flop: made hand
 * (evaluateHand) plus an optional draw hint. Returns null when there is nothing to say.
 */
export interface HandDescription {
  main: string;
  draw: string | null;
}

export function describeHandParts(hole: CardCode[] | null, board: CardCode[]): HandDescription | null {
  if (!hole || hole.length < 2) return null;
  const h = hole.slice(0, 2);
  if (board.length < 3) {
    const a = h[0];
    const b = h[1];
    if (a && b && rankOf(a) === rankOf(b)) return { main: `Paar ${plur(rankOf(a))}`, draw: null };
    return null;
  }
  const ev = evaluateHand([...h, ...board]);
  const t = ev.tiebreakers;
  const t0 = t[0] ?? 0;
  const t1 = t[1] ?? 0;
  let text: string;
  switch (ev.category) {
    case 0:
      text = `${sing(t0)} hoch`;
      break;
    case 1:
      text = `Paar ${plur(t0)}`;
      break;
    case 2:
      text = `${plur(t0)} und ${plur(t1)}`;
      break;
    case 3:
      text = `Drilling ${plur(t0)}`;
      break;
    case 4:
      text = `Straße ${STRAIGHT_TO[t0] ?? 'zum Ass'}`;
      break;
    case 5:
      text = `Flush, ${sing(t0)} hoch`;
      break;
    case 6:
      text = `${plur(t0)} voll ${plur(t1)}`;
      break;
    case 7:
      text = `Vierling ${plur(t0)}`;
      break;
    default:
      text = ev.name === 'Royal Flush' ? 'Royal Flush' : 'Straight Flush';
  }
  return { main: text, draw: drawSuffix(h, board, ev.category) };
}

/** Single-string form (main + draw hint), used for title/aria. */
export function describeHand(hole: CardCode[] | null, board: CardCode[]): string | null {
  const d = describeHandParts(hole, board);
  return d ? (d.draw ? `${d.main} · ${d.draw}` : d.main) : null;
}
