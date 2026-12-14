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

/** Hinoki stool with name, stack, action tag and the flush turn-timer arc. */
export default function Seat({
  seat, isMe, isActive, isWinner, deadlineTs, timerSec, bigBlind, showBB, onToggleBB, onOwnClick,
}: Props) {
  const stool = useRasterAsset('stool');
  const timed = isActive && deadlineTs !== null;
  const now = useNow(timed);
  const remainingMs = deadlineTs !== null ? Math.max(0, deadlineTs - now) : 0;
  const frac = timerSec > 0 && deadlineTs !== null ? Math.min(1, remainingMs / (timerSec * 1000)) : 1;
  const secs = Math.ceil(remainingMs / 1000);
  const urgent = timed && remainingMs <= 6000;

  const away = seat.status === 'away' || !seat.isConnected || seat.status === 'sitting_out';
  const classes = [
    'kyoto-seat',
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
      data-qa="seat"
      onClick={isMe ? onOwnClick : undefined}
      role={isMe ? 'button' : undefined}
      tabIndex={isMe ? 0 : undefined}
      onKeyDown={isMe ? (e) => { if (e.key === 'Enter') onOwnClick(); } : undefined}
      aria-label={isMe ? 'Emoji-Rad öffnen' : seat.name}
    >
      {timed && <TurnTimerRing frac={frac} secs={secs} hero={isMe} />}
      {stool ? (
        <img className="kyoto-stool-img" src={stool} alt="" draggable={false} />
      ) : (
        <span className="kyoto-stool-img kyoto-stool-css" aria-hidden />
      )}
      {isWinner && <span className="kyoto-winner-mark" data-qa="winner" aria-hidden />}
      <div className="kyoto-stool-text">
        {seat.isHost && <span className="kyoto-host">Host</span>}
        <div className="kyoto-player-name">{seat.name}</div>
        {isMe ? (
          <button
            type="button"
            className="kyoto-player-stack tabular-nums"
            title="Zwischen Chips und BB umschalten"
            onClick={(e) => {
              e.stopPropagation();
              onToggleBB();
            }}
          >
            <AmountText text={stackText} />
          </button>
        ) : (
          <div className="kyoto-player-stack tabular-nums">
            <AmountText text={stackText} />
          </div>
        )}
        {timed ? (
          <div className={`kyoto-player-action-tag tabular-nums ${urgent ? 'is-urgent' : ''}`}>{secs}s</div>
        ) : (
          flag && (
            <div className={`kyoto-player-action-tag is-${flag.kind}`}>
              {flag.short ? (
                <>
                  <span className="kyoto-flag-long">{flag.text}</span>
                  <span className="kyoto-flag-short">{flag.short}</span>
                </>
              ) : (
                flag.text
              )}
            </div>
          )
        )}
      </div>
    </div>
  );
}
