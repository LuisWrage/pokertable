import type { PublicSeatState } from '../../../shared/types/protocol';

type FlagKind = 'check' | 'call' | 'raise' | 'allin' | 'fold' | 'hand' | 'muted';

export interface SeatFlag {
  text: string;
  kind: FlagKind;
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

const TIMEOUT_SUFFIX = ' (Zeit)';

/** The verb of an action, and that the clock made it. */
const verbFlag = (verb: string, label: string, kind: FlagKind): SeatFlag => ({ text: label.endsWith(TIMEOUT_SUFFIX) ? `${verb}${TIMEOUT_SUFFIX}` : verb, kind });

/** The one word a seat says about its state (or null when there is nothing to say). */
export function seatFlag(seat: PublicSeatState): SeatFlag | null {
  if (seat.place) return { text: `${seat.place}. Platz`, kind: seat.place === 1 ? 'hand' : 'muted' };
  if (seat.status === 'away' || !seat.isConnected) return { text: 'Abwesend', kind: 'muted' };
  if (seat.status === 'sitting_out') return { text: 'Sitzt aus', kind: 'muted' };
  const label = seat.lastActionLabel ?? '';
  if (seat.status === 'folded') return verbFlag('Fold', label, 'fold');

  const hand = HAND_NAMES[label];
  if (hand) return { text: hand, kind: 'hand' };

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
