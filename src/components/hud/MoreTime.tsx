import { TIME_RESERVE_SEC } from '../../../shared/config/timeReserve';
import { feel } from '../../utils/feel';

/** Beside the action buttons, in the last seconds of the own turn: half a minute more, once per visit. */
export default function MoreTime({ onMoreTime }: { onMoreTime: () => void }) {
  return (
    <button
      type="button"
      className="hud-btn more-time"
      data-qa="more-time"
      onClick={() => {
        feel('done');
        onMoreTime();
      }}
    >
      {TIME_RESERVE_SEC} s mehr
    </button>
  );
}
