import { useEffect, useRef } from 'react';
import type { PublicSeatState } from '../../types/protocol';
import type { SeatActionEvent } from '../../hooks/useSeatActionEvents';
import { MOTION } from '../../hooks/useSeatActionEvents';
import { TURN_TIMER_FAST_PULSE, getTurnTimerColor } from '../../utils/turnTimerColor';
import { fmtAmount } from '../common/format';
import { AmountText } from '../table/BetTag';

function progressOf(deadlineTs: number | null, timerSec: number): number {
  if (deadlineTs === null || timerSec <= 0) return 1;
  return Math.min(1, Math.max(0, (deadlineTs - Date.now()) / (timerSec * 1000)));
}

/**
 * Turn timer along the rounded tile edge: one `<rect rx="10">` with pathLength 100 that runs down at 60 fps
 * (requestAnimationFrame, no React render per frame) and shifts white -> yellow -> orange -> red with a soft glow
 * (getTurnTimerColor, the same interpolation as the desktop ring). Two identical layers carry the calm / fast
 * breathing pulse and cross-fade in the last 20 %.
 */
export function TileTimerRing({ deadlineTs, timerSec }: { deadlineTs: number | null; timerSec: number }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const arcs = useRef<Array<SVGRectElement | null>>([]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    let raf = 0;
    let lastFast: boolean | null = null;
    const paint = () => {
      const p = progressOf(deadlineTs, timerSec);
      const color = getTurnTimerColor(p);
      const offset = String(100 * (1 - p));
      for (const arc of arcs.current) {
        if (!arc) continue;
        arc.setAttribute('stroke-dashoffset', offset);
        arc.style.stroke = color.css;
      }
      svg.style.filter = color.glow;
      const fast = deadlineTs !== null && p <= TURN_TIMER_FAST_PULSE;
      if (fast !== lastFast) {
        svg.classList.toggle('is-fast', fast);
        lastFast = fast;
      }
      if (deadlineTs !== null && p > 0) raf = window.requestAnimationFrame(paint);
    };
    paint();
    return () => window.cancelAnimationFrame(raf);
  }, [deadlineTs, timerSec]);

  const arc = (i: number) => (
    <rect
      ref={(el) => {
        arcs.current[i] = el;
      }}
      className="m-tile-timer-arc"
      x="0"
      y="0"
      width="100%"
      height="100%"
      rx="10"
      ry="10"
      fill="none"
      strokeWidth="2.8"
      strokeLinecap="round"
      pathLength={100}
      strokeDasharray="100"
      strokeDashoffset={0}
    />
  );

  return (
    <svg ref={svgRef} className={`m-tile-timer ${deadlineTs === null ? 'is-idle' : ''}`} data-qa="turn-timer-ring" aria-hidden>
      <rect className="m-tile-timer-track" x="0" y="0" width="100%" height="100%" rx="10" ry="10" fill="none" strokeWidth="2.2" />
      <g className="m-tile-timer-layer is-calm">{arc(0)}</g>
      <g className="m-tile-timer-layer is-fast">{arc(1)}</g>
    </svg>
  );
}

interface Props {
  seat: PublicSeatState;
  /** The hero's own wide status tile (name, stack, sticker trigger). */
  isMe: boolean;
  isActive: boolean;
  isWinner: boolean;
  deadlineTs: number | null;
  timerSec: number;
  bigBlind: number;
  showBB: boolean;
  /** Live choreography events of this seat (call / check rim, raise sweep, win rim). */
  fx?: SeatActionEvent[];
  /** The hand is decided: the timer steps back. */
  handOver?: boolean;
  /** Hero: tap opens the sticker fan. */
  onOwnClick?: () => void;
  stickerOpen?: boolean;
  /** Spectator view of a bot tile: a tap takes the seat over. */
  onTakeOver?: () => void;
}

/**
 * Kyoto seat tile (portrait phone): a compact rounded basalt plate with a warm hinoki hairline, the name on line 1
 * and the stack (IBM Plex Mono, tabular) on line 2. Fold darkens the plate but keeps it opaque; the winner gets an
 * emerald edge; the player on the clock gets the rect timer ring along the edge.
 */
export default function MobileSeatTile({
  seat, isMe, isActive, isWinner, deadlineTs, timerSec, bigBlind, showBB, fx = [], handOver = false,
  onOwnClick, stickerOpen = false, onTakeOver,
}: Props) {
  const folded = seat.status === 'folded';
  const away = seat.status === 'away' || !seat.isConnected || seat.status === 'sitting_out';
  const allin = seat.status === 'allin' && !handOver;
  const classes = [
    'm-tile',
    isMe ? 'is-hero' : '',
    isActive ? 'is-active' : '',
    folded ? 'is-folded' : '',
    away ? 'is-away' : '',
    isWinner ? 'is-winner' : '',
    allin ? 'is-allin' : '',
    isMe && stickerOpen ? 'is-sticker-open' : '',
    onTakeOver ? 'can-take' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const stack = fmtAmount(seat.stack, bigBlind, showBB);
  const onClick = isMe ? onOwnClick : onTakeOver;
  const tag = folded ? 'Fold' : allin ? 'All-in' : away ? 'Weg' : null;

  return (
    <div
      className={classes}
      data-qa="seat"
      data-seat-tile={seat.seatIndex}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => { if (e.key === 'Enter') onClick(); } : undefined}
      aria-label={isMe ? 'Sticker senden' : onTakeOver ? `Platz von ${seat.name} übernehmen` : seat.name}
      aria-haspopup={isMe ? 'menu' : undefined}
      aria-expanded={isMe ? stickerOpen : undefined}
    >
      {isActive && !handOver && <TileTimerRing deadlineTs={deadlineTs} timerSec={timerSec} />}
      {fx.map((ev) => {
        const delay = { animationDelay: `${ev.delay}s` };
        if (ev.kind === 'call' || ev.kind === 'check') return <span key={ev.id} className="m-tile-rim is-blue" style={delay} aria-hidden />;
        if (ev.kind === 'bet' || ev.kind === 'raise') return <span key={ev.id} className="m-tile-rim is-raise" style={delay} aria-hidden />;
        if (ev.kind === 'win') {
          const at = { animationDelay: `${ev.delay + MOTION.toWinner * 0.6}s` };
          return <span key={ev.id} className="m-tile-rim is-win" style={at} aria-hidden />;
        }
        return null;
      })}
      {isWinner && <span className="m-tile-winner" data-qa="winner" aria-hidden />}
      {isMe ? (
        <div className="m-tile-row">
          <span className="m-tile-name">{seat.name}</span>
          <span className="m-tile-stack tabular-nums">
            <AmountText text={stack} />
          </span>
          {tag && <span className="m-tile-tag">{tag}</span>}
          <span className={`m-tile-sticker ${stickerOpen ? 'is-on' : ''}`} aria-hidden>
            <img src="/assets/emojis/cool.webp" alt="" draggable={false} />
          </span>
        </div>
      ) : (
        <>
          <div className="m-tile-line1">
            {seat.isBot && <span className="m-tile-bot">Bot</span>}
            <span className="m-tile-name">{seat.name}</span>
          </div>
          <div className="m-tile-line2">
            <span className="m-tile-stack tabular-nums">
              <AmountText text={stack} />
            </span>
            {tag && <span className="m-tile-tag">{tag}</span>}
          </div>
          {seat.isBot && seat.reservedForPlayerId && <span className="m-tile-hint">Reserviert</span>}
        </>
      )}
    </div>
  );
}

/** Free seat: a quiet dashed tile with "+ Frei" (tap = sit down or invite). */
export function MobileEmptyTile({ canSit, canInvite, seatIndex, onSit, onInvite }: {
  canSit: boolean;
  canInvite: boolean;
  seatIndex: number;
  onSit: () => void;
  onInvite?: () => void;
}) {
  return (
    <button
      type="button"
      className={`m-tile m-tile-empty ${canSit ? 'can-sit' : canInvite ? 'can-invite' : 'is-quiet'}`}
      data-qa={canSit ? 'empty-seat' : canInvite ? 'empty-seat-invite' : undefined}
      disabled={!canSit && !canInvite}
      onClick={() => (canSit ? onSit() : onInvite?.())}
      aria-label={canSit ? `Platz ${seatIndex + 1} einnehmen` : 'Freund einladen'}
    >
      <span className="m-tile-plus" aria-hidden>+</span>
      <span className="m-tile-free">{canSit ? 'Frei' : canInvite ? 'Einladen' : 'Frei'}</span>
    </button>
  );
}
