import { TIME_RESERVE_SEC } from '../../../shared/config/timeReserve';
import Button from '../ui/Button';

/** Beside the action buttons, in the last seconds of the own turn: half a minute more, once per visit. */
export default function MoreTime({ onMoreTime }: { onMoreTime: () => void }) {
  return (
    <Button size="s" icon="clock" className="more-time" data-qa="more-time" onClick={onMoreTime}>
      {TIME_RESERVE_SEC} s mehr
    </Button>
  );
}
