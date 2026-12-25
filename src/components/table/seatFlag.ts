import type { PublicSeatState } from '../../../shared/types/protocol';

type FlagKind = 'check' | 'call' | 'raise' | 'allin' | 'fold' | 'hand' | 'muted';

export interface SeatFlag {
  text: string;
  kind: FlagKind;
  /** Shortest form for small stages (hand names only) */
  short?: string;
}

const HAND_NAMES: Record<string, string> = {
  'Royal Flush': 'Royal Flush',
  'Straight Flush': 'Str. Flush',
  'Four of a Kind': 'Vierling',
  'Full House': 'Full House',
  Flush: 'Flush',
  Straight: 'Straße',
  'Three of a Kind': 'Drilling',
  'Two Pair': '2 Paare',
  'One Pair': 'Paar',
  Pair: 'Paar',
  'High Card': 'Hohe Karte',
};

/** Only what is wider than a phone stool. */
const HAND_SHORT: Record<string, string> = {
  'Royal Flush': 'Royal',
  'Full House': 'Full',
  'High Card': 'Hoch',
};

const TIMEOUT_SUFFIX = ' (Zeit)';

function withSuffix(verb: string, label: string): string {
  return label.endsWith(TIMEOUT_SUFFIX) ? `${verb}${TIMEOUT_SUFFIX}` : verb;
}

/** Flag with the timeout suffix; narrow stages fall back to the bare verb. */
function verbFlag(verb: string, label: string, kind: SeatFlag['kind']): SeatFlag {
  const text = withSuffix(verb, label);
  return text === verb ? { text, kind } : { text, kind, short: verb };
}

/** Maps a seat to the pennant flag on its stool rim (or null when nothing should show). */
export function seatFlag(seat: PublicSeatState): SeatFlag | null {
  if (seat.place) return { text: `${seat.place}. Platz`, kind: seat.place === 1 ? 'hand' : 'muted' };
  if (seat.status === 'away' || !seat.isConnected) return { text: 'Kurz abwesend', kind: 'muted', short: 'Abwesend' };
  if (seat.status === 'sitting_out') return { text: 'Sitzt aus', kind: 'muted' };
  const label = seat.lastActionLabel ?? '';
  if (seat.status === 'folded') return verbFlag('Fold', label, 'fold');

  const hand = HAND_NAMES[label];
  if (hand) return { text: hand, kind: 'hand', short: HAND_SHORT[label] };

  if (label.startsWith('Check')) return verbFlag('Check', label, 'check');
  if (label.startsWith('Call')) return verbFlag('Call', label, 'call');
  if (label.startsWith('Bet')) return verbFlag('Bet', label, 'raise');
  if (label.startsWith('Raise')) return verbFlag('Raise', label, 'raise');
  if (label.startsWith('All-In')) return verbFlag('All-In', label, 'allin');
  if (label.startsWith('Fold')) return verbFlag('Fold', label, 'fold');
  if (label.startsWith('SB') || label.startsWith('BB') || label.startsWith('Gewinnt')) {
    return seat.status === 'allin' ? { text: 'All-In', kind: 'allin' } : null;
  }
  if (seat.status === 'allin') return { text: 'All-In', kind: 'allin' };
  return null;
}
