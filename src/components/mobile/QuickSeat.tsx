import type { PublicSeatState } from '../../../shared/types/protocol';
import { pickQuickSeat } from './pickQuickSeat';

interface Props {
  seats: ReadonlyArray<PublicSeatState | null>;
  onSeat: (seatIndex: number) => void;
}

/**
 * Spectator call to action in the thumb zone (portrait phone): one light primary button that seats the hero at once
 * (free seat or a bot seat to take over, the 6 o'clock seat first), and one quiet line below it. Nothing on the felt.
 */
export default function QuickSeat({ seats, onSeat }: Props) {
  const target = pickQuickSeat(seats);
  if (target === null) {
    return (
      <div className="m-quickseat" data-qa="quick-seat-zone">
        <p className="m-quickseat-hint">Alle Plätze sind besetzt. Du schaust zu.</p>
      </div>
    );
  }
  const takesBot = seats[target] !== null;
  return (
    <div className="m-quickseat" data-qa="quick-seat-zone">
      <button type="button" className="m-quickseat-btn" data-qa="quick-seat" onClick={() => onSeat(target)}>
        {takesBot ? 'Mitspielen' : 'Platz nehmen'}
      </button>
      {seats.includes(null) && <p className="m-quickseat-hint">Oder tipp auf einen freien Platz.</p>}
    </div>
  );
}
