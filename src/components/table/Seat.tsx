import { motion } from 'framer-motion';
import type { PublicSeatState } from '../../types/protocol';
import { useRasterAsset } from '../../hooks/useRasterAsset';
import { useNow } from '../../hooks/useNow';
import { fmtAmount } from '../common/format';

interface Props {
  seat: PublicSeatState;
  isMe: boolean;
  isActive: boolean;
  isWinner: boolean;
  winAmount: number;
  deadlineTs: number | null;
  timerSec: number;
  bigBlind: number;
  showBB: boolean;
  onToggleBB: () => void;
  onOwnClick: () => void;
}

const RING_R = 46;
const RING_C = 2 * Math.PI * RING_R;

function statusText(seat: PublicSeatState): string | null {
  if (seat.status === 'away' || !seat.isConnected) return 'Abwesend';
  if (seat.status === 'sitting_out') return 'Sitzt aus';
  if (seat.status === 'allin') return 'All-In';
  if (seat.status === 'folded') return 'Fold';
  return seat.lastActionLabel ?? null;
}

export default function Seat({
  seat, isMe, isActive, isWinner, winAmount, deadlineTs, timerSec, bigBlind, showBB, onToggleBB, onOwnClick,
}: Props) {
  const stool = useRasterAsset('stool');
  const now = useNow(isActive && deadlineTs !== null);
  const remainingMs = deadlineTs !== null ? Math.max(0, deadlineTs - now) : 0;
  const frac = timerSec > 0 && deadlineTs !== null ? Math.min(1, remainingMs / (timerSec * 1000)) : 1;
  const secs = Math.ceil(remainingMs / 1000);
  const urgent = isActive && deadlineTs !== null && secs <= 5;

  const classes = [
    'stool-seat',
    isMe ? 'is-me' : '',
    isActive ? 'is-active' : '',
    seat.status === 'folded' ? 'is-folded' : '',
    seat.status === 'away' || !seat.isConnected ? 'is-away' : '',
    seat.status === 'sitting_out' ? 'is-away' : '',
    isWinner ? 'is-winner' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const status = statusText(seat);

  return (
    <div className={classes} onClick={isMe ? onOwnClick : undefined} role={isMe ? 'button' : undefined} tabIndex={isMe ? 0 : undefined}
      onKeyDown={isMe ? (e) => { if (e.key === 'Enter') onOwnClick(); } : undefined}
      aria-label={isMe ? 'Emoji-Rad öffnen' : seat.name}>
      <div className="stool-body" style={stool ? { backgroundImage: `url(${stool})` } : undefined} />
      {isActive && (
        <>
          <img className="turn-ring animate-turn-halo" src="/assets/ui/turn-ring.svg" alt="" draggable={false} />
          {deadlineTs !== null && (
            <svg className={`turn-timer ${urgent ? 'is-urgent' : ''}`} viewBox="0 0 100 100" aria-hidden>
              <circle className="turn-timer-track" cx="50" cy="50" r={RING_R} />
              <circle className="turn-timer-arc" cx="50" cy="50" r={RING_R} strokeDasharray={RING_C} strokeDashoffset={RING_C * (1 - frac)} />
            </svg>
          )}
        </>
      )}
      <span className="stool-name">{seat.name}</span>
      {isMe ? (
        <button
          type="button"
          className="stool-stack stack-toggle tabular-nums"
          title="Zwischen Chips und BB umschalten"
          onClick={(e) => {
            e.stopPropagation();
            onToggleBB();
          }}
        >
          {fmtAmount(seat.stack, bigBlind, showBB)}
        </button>
      ) : (
        <span className="stool-stack tabular-nums">{fmtAmount(seat.stack, bigBlind, showBB)}</span>
      )}
      {isActive && deadlineTs !== null && <span className={`turn-secs tabular-nums ${urgent ? 'is-urgent' : ''}`}>{secs}s</span>}
      {seat.isHost && <span className="host-tag">Host</span>}
      {status && <span className={`status-pill status-${seat.status}`}>{status}</span>}
      {isWinner && winAmount > 0 && (
        <motion.span
          className="win-pop tabular-nums"
          initial={{ opacity: 0, y: 8, scale: 0.8 }}
          animate={{ opacity: 1, y: -6, scale: 1 }}
          transition={{ type: 'spring', stiffness: 220, damping: 18 }}
        >
          +{fmtAmount(winAmount, bigBlind, showBB)}
        </motion.span>
      )}
    </div>
  );
}
