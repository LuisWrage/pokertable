import type { PublicSeatState } from '../../types/protocol';
import { useRasterAsset } from '../../hooks/useRasterAsset';
import { useNow } from '../../hooks/useNow';
import { fmtAmount } from '../common/format';
import { AmountText } from './BetTag';
import TurnTimerRing from './TurnTimerRing';
import { seatFlag } from './seatFlag';

interface Props {
  seat: PublicSeatState;
  isMe: boolean;
  isActive: boolean;
  isWinner: boolean;
  deadlineTs: number | null;
  timerSec: number;
  bigBlind: number;
  showBB: boolean;
  onToggleBB: () => void;
  onOwnClick: () => void;
}

/** Stool with name, stack, status pennant and the precise turn-timer ring. */
export default function Seat({
  seat, isMe, isActive, isWinner, deadlineTs, timerSec, bigBlind, showBB, onToggleBB, onOwnClick,
}: Props) {
  const stool = useRasterAsset('stool');
  const timed = isActive && deadlineTs !== null;
  const now = useNow(timed);
  const remainingMs = deadlineTs !== null ? Math.max(0, deadlineTs - now) : 0;
  const frac = timerSec > 0 && deadlineTs !== null ? Math.min(1, remainingMs / (timerSec * 1000)) : 1;
  const secs = Math.ceil(remainingMs / 1000);
  const urgent = timed && remainingMs <= 5000;

  const away = seat.status === 'away' || !seat.isConnected || seat.status === 'sitting_out';
  const classes = [
    'pt-seat',
    isMe ? 'is-hero' : '',
    isActive ? 'is-active' : '',
    seat.status === 'folded' ? 'is-folded' : '',
    away ? 'is-away' : '',
    isWinner ? 'is-winner' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const flag = seatFlag(seat);
  const stackText = fmtAmount(seat.stack, bigBlind, showBB);

  return (
    <div
      className={classes}
      onClick={isMe ? onOwnClick : undefined}
      role={isMe ? 'button' : undefined}
      tabIndex={isMe ? 0 : undefined}
      onKeyDown={isMe ? (e) => { if (e.key === 'Enter') onOwnClick(); } : undefined}
      aria-label={isMe ? 'Emoji-Rad öffnen' : seat.name}
    >
      {isActive && <span className="pt-halo" aria-hidden />}
      <div className="pt-disc" aria-hidden>
        <div className="pt-stool-art" style={stool ? { backgroundImage: `url(${stool})` } : undefined} />
      </div>
      {timed && <TurnTimerRing frac={frac} secs={secs} hero={isMe} />}
      {seat.isHost && <span className="pt-host">Host</span>}
      <span className="pt-name">{seat.name}</span>
      {isMe ? (
        <button
          type="button"
          className="pt-stack tabular-nums"
          title="Zwischen Chips und BB umschalten"
          onClick={(e) => {
            e.stopPropagation();
            onToggleBB();
          }}
        >
          <AmountText text={stackText} />
        </button>
      ) : (
        <span className="pt-stack tabular-nums">
          <AmountText text={stackText} />
        </span>
      )}
      {timed ? (
        <span className={`pt-secs tabular-nums ${urgent ? 'is-urgent' : ''}`}>{secs}s</span>
      ) : (
        flag && <span className={`pt-flag is-${flag.kind}`}>{flag.short ? (
            <>
              <span className="pt-flag-long">{flag.text}</span>
              <span className="pt-flag-short">{flag.short}</span>
            </>
          ) : (
            flag.text
          )}
        </span>
      )}
    </div>
  );
}
