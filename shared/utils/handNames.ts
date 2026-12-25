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

/** The table's German name for a hand rank label of the engine ("One Pair" -> "Paar"); unknown labels pass through. */
export function germanHandLabel(label: string): string {
  return LABEL_DE[label] ?? label;
}

/** Whom or what somebody makes ("trifft …"), and with what somebody wins ("gewinnt mit …"). */
const IN_A_SENTENCE: Record<string, { makes: string; with: string }> = {
  'High Card': { makes: 'die höchste Karte', with: 'der höchsten Karte' },
  'One Pair': { makes: 'ein Paar', with: 'einem Paar' },
  'Two Pair': { makes: 'zwei Paare', with: 'zwei Paaren' },
  'Three of a Kind': { makes: 'den Drilling', with: 'einem Drilling' },
  Straight: { makes: 'die Straße', with: 'einer Straße' },
  Flush: { makes: 'den Flush', with: 'einem Flush' },
  'Full House': { makes: 'das Full House', with: 'einem Full House' },
  'Four of a Kind': { makes: 'den Vierling', with: 'einem Vierling' },
  'Straight Flush': { makes: 'den Straight Flush', with: 'einem Straight Flush' },
  'Royal Flush': { makes: 'den Royal Flush', with: 'einem Royal Flush' },
};

export const handInSentence = (label: string): { makes: string; with: string } => IN_A_SENTENCE[label] ?? { makes: label, with: label };
