import type { PublicSeatState } from '../../types/protocol';

export type FlagKind = 'check' | 'call' | 'raise' | 'allin' | 'fold' | 'hand' | 'muted';

export interface SeatFlag {
  text: string;
  kind: FlagKind;
  /** Shortest form for small stages (hand names only) */
  short?: string;
}

const HAND_NAMES: Record<string, string> = {
  'Royal Flush': 'Royal Flush',
  'Straight Flush': 'St. Flush',
  'Four of a Kind': 'Vierling',
  'Full House': 'Full House',
  Flush: 'Flush',
  Straight: 'Straße',
  'Three of a Kind': 'Drilling',
  'Two Pair': '2 Paare',
  'One Pair': 'Paar',
  Pair: 'Paar',
  'High Card': 'Hoch',
};

const HAND_SHORT: Record<string, string> = {
  'Royal Flush': 'Royal',
  'Straight Flush': 'St.Fl.',
  'Four of a Kind': 'Vierl.',
  'Full House': 'Full H.',
  'Three of a Kind': 'Drill.',
  'Two Pair': '2 Paar',
  'High Card': 'Hoch',
};

const TIMEOUT_SUFFIX = ' (Zeit)';

function withSuffix(verb: string, label: string): string {
  return label.endsWith(TIMEOUT_SUFFIX) ? `${verb}${TIMEOUT_SUFFIX}` : verb;
}

/** Maps a seat to the pennant flag on its stool rim (or null when nothing should show). */
export function seatFlag(seat: PublicSeatState): SeatFlag | null {
  if (seat.status === 'away' || !seat.isConnected) return { text: 'Abwesend', kind: 'muted' };
  if (seat.status === 'sitting_out') return { text: 'Sitzt aus', kind: 'muted' };
  const label = seat.lastActionLabel ?? '';
  if (seat.status === 'folded') return { text: withSuffix('Fold', label), kind: 'fold' };

  const hand = HAND_NAMES[label];
  if (hand) return { text: hand, kind: 'hand', short: HAND_SHORT[label] };

  if (label.startsWith('Check')) return { text: withSuffix('Check', label), kind: 'check' };
  if (label.startsWith('Call')) return { text: withSuffix('Call', label), kind: 'call' };
  if (label.startsWith('Bet')) return { text: withSuffix('Bet', label), kind: 'raise' };
  if (label.startsWith('Raise')) return { text: withSuffix('Raise', label), kind: 'raise' };
  if (label.startsWith('All-In')) return { text: withSuffix('All-In', label), kind: 'allin' };
  if (label.startsWith('Fold')) return { text: withSuffix('Fold', label), kind: 'fold' };
  if (label.startsWith('SB') || label.startsWith('BB') || label.startsWith('Gewinnt')) {
    return seat.status === 'allin' ? { text: 'All-In', kind: 'allin' } : null;
  }
  if (seat.status === 'allin') return { text: 'All-In', kind: 'allin' };
  return null;
}
