import { BADGE_SRC, catalogItem, stoolSrc } from '../../cosmetics/loadout';
import { useEffect, useRef } from 'react';
import type { PublicSeatState } from '../../types/protocol';
import type { SeatActionEvent } from '../../hooks/useSeatActionEvents';
import { useNow } from '../../hooks/useNow';
import { fmtOnTable } from '../../utils/format';
import { AmountText } from './BetTag';
import TurnTimerRing, { RIM_VIEWBOX, URGENT_SECS, turnPhase } from './TurnTimerRing';
import { MOTION } from '../../hooks/useSeatActionEvents';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { seatFlag } from './seatFlag';
import { useCompetitiveTable } from '../competitive/competitiveContext';
import { LineIcon } from '../competitive/CompIcon';
import WinMoment from './WinMoment';
import { shouldPlayWinMoment } from '../../cosmetics/winMoment';
import { useOthersFx } from '../../cosmetics/fxPrefs';
import { OPENS_PLAYER, useTablePlayers } from '../social/playerContext';

interface Props {
  seat: PublicSeatState;
  isMe: boolean;
  isActive: boolean;
  isWinner: boolean;
  deadlineTs: number | null;
  timerSec: number;
  bigBlind: number;
  showBB: boolean;
  /** Click / tap / Enter on the hero's own name circle (pointerType '' for keyboard). */
  onOwnClick: (pointerType: string) => void;
  /** Hero sticker menu is open: the name circle lifts softly (scale + contact shadow + hinoki rim). */
  stickerOpen?: boolean;
  /** Live choreography events of this seat (check ripple, call pulse, raise sweep, ...). */
  fx?: SeatActionEvent[];
  /** The hand is decided (showdown / won): action plaques and the all-in frame step back. */
  handOver?: boolean;
  /** Spectator view of a bot stool: click takes the seat over ("Platz übernehmen"). */
  onTakeOver?: () => void;
}

/** Rim-hugging circle in the same geometry as the turn arc (TurnTimerRing). */
const RIM_R = 50.65;

/** Action flags shown by the callouts above the stool; the rest (fold, hand names, away) stay inside. */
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
  seat, isMe, isActive, isWinner, deadlineTs, timerSec, bigBlind, showBB, onOwnClick,
  fx = [], handOver = false, onTakeOver, stickerOpen = false,
}: Props) {
  const compTable = useCompetitiveTable();
  const afk = !!seat.competitive?.isAfk;
  // Competitive: a click on another player's AFK stool opens the kick vote popover.
  const onAfk = compTable && afk && !isMe ? (el: HTMLElement) => compTable.onAfkSeat(seat.seatIndex, el.getBoundingClientRect()) : undefined;
  // Everybody else's stool opens their player window, unless a tap there already means something else.
  const players = useTablePlayers();
  const onOpen = players && !isMe && !onTakeOver && !onAfk ? (el: HTMLElement) => players.open(seat, el) : undefined;
  const onStool = isMe ? undefined : onTakeOver ?? onAfk ?? onOpen;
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
  const allin = seat.status === 'allin' && seat.stack === 0 && !handOver;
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
    onAfk && !onTakeOver ? 'is-afk-kickable' : '',
    onOpen ? 'can-open' : '',
    onOpen && players?.shown === seat.playerId ? 'is-shown' : '',
  ]
    .filter(Boolean)
    .join(' ');

  // Equipped win moment: once per won showdown or big pot, after the payout glide (same beat as the win rim).
  const othersFx = useOthersFx();
  const winFx = seat.win ? [...fx].reverse().find((e) => e.kind === 'win' && shouldPlayWinMoment(e, bigBlind)) : undefined;

  const flag = seatFlag(seat);
  const innerFlag = flag && !PLAQUE_FLAGS.has(flag.kind) ? flag : null;
  const stackText = fmtOnTable(seat.stack, bigBlind, showBB);

  return (
    <div
      className={classes}
      data-qa="seat"
      data-player={seat.playerId}
      onClick={
        isMe
          ? (e) => onOwnClick(e.detail === 0 ? '' : (e.nativeEvent as PointerEvent).pointerType ?? 'mouse')
          : onStool && ((e) => onStool(e.currentTarget))
      }
      role={isMe || onStool ? 'button' : undefined}
      tabIndex={isMe || onStool ? 0 : undefined}
      onKeyDown={
        isMe || onStool
          ? (e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            if (isMe) onOwnClick('');
            else onStool?.(e.currentTarget);
          }
          : undefined
      }
      aria-description={seat.isExplicitBot ? 'Klassischer Bot' : undefined}
      title={onTakeOver ? 'Platz übernehmen' : seat.name}
      aria-label={isMe ? `Dein Platz, ${seat.name}: Sticker senden` : onTakeOver ? `Platz von ${seat.name} übernehmen` : onAfk ? `${seat.name} ist abwesend` : onOpen ? `${seat.name} ansehen` : seat.name}
      aria-haspopup={isMe ? 'menu' : onOpen ? 'dialog' : undefined}
      {...(onOpen ? OPENS_PLAYER : {})}
      aria-expanded={isMe ? stickerOpen : undefined}
    >
      <span className="kyoto-seat-contact" aria-hidden />
      {seat.isBot && !isMe && (onTakeOver || seat.reservedForPlayerId) && (
        <span className={`kyoto-takeover-hint${seat.reservedForPlayerId ? ' is-reserved' : ''}`} aria-hidden>
          {seat.reservedForPlayerId ? 'Reserviert' : 'Platz übernehmen'}
        </span>
      )}
      <div className="kyoto-seat-body" ref={bodyRef}>
        {/* Always mounted: the phase class only cross-fades the three constant wave layers (450ms), also when the
            turn arrives or moves on. */}
        <span className={`kyoto-turn-pulse ${phase ? `is-${phase}` : 'is-off'}`} aria-hidden>
          <span className="kyoto-turn-pulse-layer is-calm" />
          <span className="kyoto-turn-pulse-layer is-mid" />
          <span className="kyoto-turn-pulse-layer is-urgent" />
        </span>
        <span className="kyoto-stool-shadow" aria-hidden />
        {/* Mounted on every stool: the turn hand-over is a cross-fade, never a hard mount / unmount. Under the stool, so
            the rim covers its inner edge. */}
        <TurnTimerRing deadlineTs={deadlineTs} timerSec={timerSec} hero={isMe} active={isActive && !handOver} />
        {/* Same box and same drawing area as the ring: a picture in a box of its own is moved to whole pixels by the
            browser, and the ring would run beside the rim. */}
        <svg className="kyoto-stool-img" viewBox={RIM_VIEWBOX} aria-hidden>
          <image href={stoolSrc(seat.rim)} width="100" height="100" />
        </svg>
        {seat.frame && !allin && !isWinner && !isActive && (
          <span className="kyoto-seat-finish" data-finish={seat.frame} aria-hidden />
        )}
        {seat.badge && BADGE_SRC[seat.badge] && (
          <img className="kyoto-seat-badge" src={BADGE_SRC[seat.badge]} alt="" draggable={false} aria-hidden />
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
              <svg key={ev.id} className="kyoto-raise-sweep" viewBox={RIM_VIEWBOX} style={delay} aria-hidden>
                <circle cx="50" cy="50" r={RIM_R} fill="none" strokeWidth="2.8" style={delay} />
              </svg>
            );
          }
          return null;
        })}
        {winFx && seat.win && (
          <WinMoment
            key={winFx.id}
            effect={seat.win}
            delay={winFx.delay + MOTION.toWinner * 0.6}
            seed={hashSeed(`${winFx.handId ?? ''}:${seat.playerId}`)}
            subtle={!isMe && othersFx === 'subtle'}
          />
        )}
        {isWinner && <span className="kyoto-winner-mark" data-qa="winner" aria-hidden />}
        <div className="kyoto-stool-text">
          {seat.isHost && <span className="kyoto-host">Host</span>}
          {seat.isExplicitBot && <span className="kyoto-host kyoto-classic" data-qa="classic-bot">BOT</span>}
          {!seat.isHost && !seat.isExplicitBot && seat.title && (
            <span className="kyoto-host kyoto-seat-title" data-qa="seat-title">{catalogItem(seat.title)?.nameDe}</span>
          )}
          <div className="kyoto-player-name">{seat.name}</div>
          {/* Plain read-out: chips / BB is switched only in the top-left HUD. A click anywhere in the own name circle
              falls through to the seat and opens the sticker menu. */}
          <div className={`kyoto-player-stack tabular-nums ${stackText.length >= 11 ? 'is-xlong' : stackText.length >= 9 ? 'is-long' : stackText.length >= 7 ? 'is-wide' : ''}`}>
            <AmountText text={stackText} />
          </div>
          {afk && !timed ? (
            // Competitive AFK: one calm status line ("AFK · Fold") instead of an extra tag above the name.
            <div className="kyoto-player-action-tag kc-afk-line" data-qa="afk-tag">
              <LineIcon name="afk" size={10} />
              AFK{innerFlag && <span className="kyoto-flag-long">{` · ${innerFlag.short ?? innerFlag.text}`}</span>}
            </div>
          ) : timed ? (
            <div className={`kyoto-player-action-tag tabular-nums ${urgent ? 'is-urgent' : ''}`}>{secs}s</div>
          ) : (
            innerFlag ? (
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
            ) : (
              // Phone layouts name the state in words as well (the desktop keeps its frame alone).
              allin && <div className="kyoto-player-action-tag kyoto-allin-word">All-In</div>
            )
          )}
        </div>
      </div>
      {fx.map((ev) =>
        ev.kind === 'check' ? (
          <span key={ev.id} className="kyoto-check-ripple" style={{ animationDelay: `${ev.delay}s` }} aria-hidden />
        ) : null,
      )}
    </div>
  );
}

/** Stable small seed from a string (same petals on every client for the same win). */
function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
