import type { PublicSeatState } from '../../../shared/types/protocol';

type FlagKind = 'check' | 'call' | 'raise' | 'allin' | 'fold' | 'hand' | 'muted';

export interface SeatFlag {
  text: string;
  /** What stands in the small seat of a phone, where the word itself would fall below a readable size. */
  short?: string;
  kind: FlagKind;
}

/** "Straight Flush" is wider than the disc is at the height of the word, in every size: the only name that is cut down. */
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

const SHORT_HANDS: Record<string, string> = { 'Royal Flush': 'Royal', 'Full House': 'Full', 'High Card': 'Hoch' };

const TIMEOUT_SUFFIX = ' (Zeit)';

/** The verb of an action, and that the clock made it. */
const verbFlag = (verb: string, label: string, kind: FlagKind): SeatFlag => (label.endsWith(TIMEOUT_SUFFIX) ? { text: `${verb}${TIMEOUT_SUFFIX}`, short: verb, kind } : { text: verb, kind });

/** Nobody is at this chair right now: the line is down, or a ranked player has let two hands go by. */
export const AWAY: SeatFlag = { text: 'Abwesend', short: 'Weg', kind: 'muted' };

/** The one word a seat says about its state (or null when there is nothing to say). */
export function seatFlag(seat: PublicSeatState): SeatFlag | null {
  if (seat.place) return { text: `${seat.place}. Platz`, kind: seat.place === 1 ? 'hand' : 'muted' };
  if (seat.status === 'away' || !seat.isConnected) return AWAY;
  if (seat.status === 'sitting_out') return { text: 'Setzt aus', kind: 'muted' };
  const label = seat.lastActionLabel ?? '';
  if (seat.status === 'folded') return verbFlag('Fold', label, 'fold');

  const hand = HAND_NAMES[label];
  if (hand) return { text: hand, short: SHORT_HANDS[label], kind: 'hand' };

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
