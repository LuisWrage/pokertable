import type { CardCode } from '../../../shared/types/protocol';
import { cardRank, type HandHighlightResult } from '../../../shared/utils/handHighlight';

/** German display text for the hero hand readout. Ranks are read from the highlighted cards, not parsed from English. */
export interface GermanHandText {
  label: string;
  detail: string | null;
}

const LABEL_DE: Record<string, string> = {
  'High Card': 'Höchste Karte',
  Pair: 'Paar',
  'One Pair': 'Paar',
  'Two Pair': 'Zwei Paare',
  'Three of a Kind': 'Drilling',
  Straight: 'Straße',
  Flush: 'Flush',
  'Full House': 'Full House',
  'Four of a Kind': 'Vierling',
  'Straight Flush': 'Straight Flush',
  'Royal Flush': 'Royal Flush',
};

const SINGULAR: Record<number, string> = {
  2: 'Zwei', 3: 'Drei', 4: 'Vier', 5: 'Fünf', 6: 'Sechs', 7: 'Sieben', 8: 'Acht', 9: 'Neun', 10: 'Zehn',
  11: 'Bube', 12: 'Dame', 13: 'König', 14: 'Ass',
};

const PLURAL: Record<number, string> = {
  2: 'Zweien', 3: 'Dreien', 4: 'Vieren', 5: 'Fünfen', 6: 'Sechsen', 7: 'Siebenen', 8: 'Achten', 9: 'Neunen',
  10: 'Zehnen', 11: 'Buben', 12: 'Damen', 13: 'Könige', 14: 'Asse',
};

const SUIT_DE: Record<string, string> = { S: 'Pik', H: 'Herz', D: 'Karo', C: 'Kreuz' };

/** Spoken name of a card: "TD" -> "Karo Zehn". */
export function germanCardName(code: CardCode): string {
  return `${SUIT_DE[code.slice(-1)]} ${SINGULAR[cardRank(code)]}`;
}

/** The table's German name for a hand rank label of the engine ("One Pair" -> "Paar"); unknown labels pass through. */
export function germanHandLabel(label: string): string {
  return LABEL_DE[label] ?? label;
}

export function germanHandText(r: HandHighlightResult): GermanHandText {
  const ranks = r.highlightedCards.map(cardRank);
  const at = (i: number) => ranks[i] ?? 0;
  const sing = (i: number) => SINGULAR[at(i)] ?? '';
  const plur = (i: number) => PLURAL[at(i)] ?? '';
  const label = LABEL_DE[r.label] ?? r.label;
  switch (r.label) {
    case 'High Card':
    case 'Straight':
    case 'Flush':
    case 'Straight Flush':
      return { label, detail: `${sing(0)} hoch` };
    case 'Pair':
    case 'Three of a Kind':
    case 'Four of a Kind':
      return { label, detail: plur(0) };
    case 'Two Pair':
      return { label, detail: `${plur(0)} & ${plur(2)}` };
    case 'Full House':
      return { label, detail: `${plur(0)} voll ${plur(3)}` };
    default:
      return { label, detail: null };
  }
}
