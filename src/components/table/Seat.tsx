import { useEffect, useRef } from 'react';
import { useReducedMotion } from 'framer-motion';
import type { PublicSeatState } from '../../types/protocol';
import type { SeatActionEvent } from '../../hooks/useSeatActionEvents';
import { useRasterAsset } from '../../hooks/useRasterAsset';
import { useNow } from '../../hooks/useNow';
import { fmtAmount } from '../common/format';
import ActionPlaque from './ActionPlaque';
import { AmountText } from './BetTag';
import TurnTimerRing, { URGENT_SECS, turnPhase } from './TurnTimerRing';
import { MOTION } from '../../hooks/useSeatActionEvents';
import { seatFlag } from './seatFlag';
import '../../styles/kyoto-bots.css';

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
  /** Click / tap / Enter on the hero's own name circle (pointerType '' for keyboard). */
  onOwnClick: (pointerType: string) => void;
  /** Hero sticker menu is open: the name circle lifts softly (scale + contact shadow + hinoki rim). */
  stickerOpen?: boolean;
  /** Live choreography events of this seat (check ripple, call pulse, raise sweep, ...). */
  fx?: SeatActionEvent[];
  /** Id of the seat's latest stamped action this hand (re-stamps the plaque once). */
  stampId?: number;
  /** The hand is decided (showdown / won): action plaques and the all-in frame step back. */
  handOver?: boolean;
  /** Spectator view of a bot stool: click takes the seat over ("Platz übernehmen"). */
  onTakeOver?: () => void;
}

/** Rim-hugging circle in the same geometry as the turn arc (TurnTimerRing). */
const RIM_R = 50.65;

/** Rim flags that moved out to the ActionPlaque; the rest (fold, hand names, away) stay inside. */
const PLAQUE_FLAGS = new Set(['check', 'call', 'raise', 'allin']);

/** Two wood-knock lifts of the stool, timed to the checkKnock double hit. */
const KNOCK_KEYFRAMES: Keyframe[] = [
  { transform: 'translateY(0px)', offset: 0 },
  { transform: 'translateY(-1.5px)', offset: 0.14 },
  { transform: 'translateY(0px)', offset: 0.26 },
  { transform: 'translateY(-1.5px)', offset: 0.6 },
  { transform: 'translateY(0px)', offset: 0.74 },
  { transform: 'translateY(0px)', offset: 1 },
];

/** Hinoki stool with name, stack, action plaque and the flush turn-timer arc. */
export default function Seat({
  seat, isMe, isActive, isWinner, deadlineTs, timerSec, bigBlind, showBB, onToggleBB, onOwnClick,
  fx = [], stampId, handOver = false, onTakeOver, stickerOpen = false,
}: Props) {
  const stool = useRasterAsset('stool');
  const reduce = useReducedMotion();
  const bodyRef = useRef<HTMLDivElement>(null);
  const timed = isActive && deadlineTs !== null;
  const now = useNow(timed);
  const remainingMs = deadlineTs !== null ? Math.max(0, deadlineTs - now) : 0;
  const frac = timerSec > 0 && deadlineTs !== null ? Math.min(1, remainingMs / (timerSec * 1000)) : 1;
  const secs = Math.ceil(remainingMs / 1000);
  const urgent = timed && secs <= URGENT_SECS;
  const phase = timed ? turnPhase(frac) : null;

  // Wood knock on CHECK: two -1.5px lifts of the stool body (WAAPI: transform only, runs once).
  const lastCheck = [...fx].reverse().find((e) => e.kind === 'check');
  const knockId = lastCheck?.id ?? 0;
  const knockDelay = lastCheck?.delay ?? 0;
  useEffect(() => {
    const el = bodyRef.current;
    if (!knockId || !el || reduce || typeof el.animate !== 'function') return;
    const anim = el.animate(KNOCK_KEYFRAMES, { duration: 280, delay: knockDelay * 1000, easing: 'linear' });
    return () => anim.cancel();
  }, [knockId, knockDelay, reduce]);

  const away = seat.status === 'away' || !seat.isConnected || seat.status === 'sitting_out';
  const allin = seat.status === 'allin' && !handOver;
  const classes = [
    'kyoto-seat',
    isMe ? 'is-hero' : '',
    isActive ? 'is-active' : '',
    seat.status === 'folded' ? 'is-folded' : '',
    away ? 'is-away' : '',
    isWinner ? 'is-winner' : '',
    allin ? 'is-allin' : '',
    isMe && stickerOpen ? 'is-sticker-open' : '',
    onTakeOver ? 'can-take' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const flag = seatFlag(seat);
  const innerFlag = flag && !PLAQUE_FLAGS.has(flag.kind) ? flag : null;
  const stackText = fmtAmount(seat.stack, bigBlind, showBB);
  const fmt = (v: number) => fmtAmount(v, bigBlind, showBB);
  // Only the seat's newest stamped action may flash as a transient plaque, and only if it closed the street.
  const newestStamp = [...fx].reverse().find((e) => e.kind === 'check' || e.kind === 'call' || e.kind === 'bet' || e.kind === 'raise' || e.kind === 'allin');
  const transient = newestStamp?.closing && newestStamp.kind !== 'bet' && newestStamp.kind !== 'raise' ? newestStamp : undefined;

  return (
    <div
      className={classes}
      data-qa="seat"
      onClick={
        isMe
          ? (e) => onOwnClick(e.detail === 0 ? '' : (e.nativeEvent as PointerEvent).pointerType ?? 'mouse')
          : onTakeOver
      }
      role={isMe || onTakeOver ? 'button' : undefined}
      tabIndex={isMe || onTakeOver ? 0 : undefined}
      onKeyDown={
        isMe
          ? (e) => { if (e.key === 'Enter') onOwnClick(''); }
          : onTakeOver
            ? (e) => { if (e.key === 'Enter') onTakeOver(); }
            : undefined
      }
      title={onTakeOver ? 'Platz übernehmen' : undefined}
      aria-label={isMe ? 'Sticker senden' : onTakeOver ? `Platz von ${seat.name} übernehmen` : seat.name}
      aria-haspopup={isMe ? 'menu' : undefined}
      aria-expanded={isMe ? stickerOpen : undefined}
    >
      <span className="kyoto-seat-contact" aria-hidden />
      {seat.isBot && !isMe && (onTakeOver || seat.reservedForPlayerId) && (
        <span className={`kyoto-takeover-hint${seat.reservedForPlayerId ? ' is-reserved' : ''}`} aria-hidden>
          {seat.reservedForPlayerId ? 'Reserviert' : 'Platz übernehmen'}
        </span>
      )}
      <div className="kyoto-seat-body" ref={bodyRef}>
        {phase && (
          // One element for the whole turn: the phase only cross-fades its three constant wave layers.
          <span className={`kyoto-turn-pulse is-${phase}`} aria-hidden>
            <span className="kyoto-turn-pulse-layer is-calm" />
            <span className="kyoto-turn-pulse-layer is-mid" />
            <span className="kyoto-turn-pulse-layer is-urgent" />
          </span>
        )}
        {isActive && !handOver && <TurnTimerRing deadlineTs={deadlineTs} timerSec={timerSec} hero={isMe} />}
        {stool ? (
          <img className="kyoto-stool-img" src={stool} alt="" draggable={false} />
        ) : (
          <span className="kyoto-stool-img kyoto-stool-css" aria-hidden />
        )}
        {allin && <span className="kyoto-allin-frame" aria-hidden />}
        {fx.map((ev) => {
          const delay = { animationDelay: `${ev.delay}s` };
          if (ev.kind === 'call' || ev.kind === 'check') return <span key={ev.id} className="kyoto-blue-rim" style={delay} aria-hidden />;
          if (ev.kind === 'win') {
            // Synced with the potWin cascade (60% into the pot glide).
            const at = { animationDelay: `${ev.delay + MOTION.toWinner * 0.6}s` };
            return <span key={ev.id} className={`kyoto-win-rim ${isMe ? 'is-hero' : 'is-opp'}`} style={at} aria-hidden />;
          }
          if (ev.kind === 'bet' || ev.kind === 'raise') {
            return (
              <svg key={ev.id} className="kyoto-raise-sweep" viewBox="0 0 100 100" style={delay} aria-hidden>
                <circle cx="50" cy="50" r={RIM_R} fill="none" strokeWidth="2.2" style={delay} />
              </svg>
            );
          }
          return null;
        })}
        {isWinner && <span className="kyoto-winner-mark" data-qa="winner" aria-hidden />}
        <div className="kyoto-stool-text">
          {seat.isHost && <span className="kyoto-host">Host</span>}
          {seat.isBot && <span className="kyoto-host">Bot</span>}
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
            innerFlag && (
              <div className={`kyoto-player-action-tag is-${innerFlag.kind}`}>
                {innerFlag.short ? (
                  <>
                    <span className="kyoto-flag-long">{innerFlag.text}</span>
                    <span className="kyoto-flag-short">{innerFlag.short}</span>
                  </>
                ) : (
                  innerFlag.text
                )}
              </div>
            )
          )}
        </div>
      </div>
      {fx.map((ev) =>
        ev.kind === 'check' ? (
          <span key={ev.id} className="kyoto-check-ripple" style={{ animationDelay: `${ev.delay}s` }} aria-hidden />
        ) : null,
      )}
      <ActionPlaque seat={seat} handOver={handOver} stampId={stampId} transient={transient} fmt={fmt} />
    </div>
  );
}
