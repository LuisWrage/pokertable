import type { PublicSeatState } from '../../../shared/types/protocol';
import Button from '../ui/Button';
import { pickQuickSeat } from './pickQuickSeat';

interface Props {
  seats: ReadonlyArray<PublicSeatState | null>;
  onSeat: (seatIndex: number) => void;
}

/** Watching on a phone: one button that sits down at once (a free chair or the one of a bot, the lowest first), and one quiet line. */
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
      <Button kind="main" wide className="m-quickseat-btn" data-qa="quick-seat" onClick={() => onSeat(target)}>
        {takesBot ? 'Mitspielen' : 'Platz nehmen'}
      </Button>
      <p className="m-quickseat-hint">Oder tippe direkt auf einen Platz am Tisch</p>
    </div>
  );
}
