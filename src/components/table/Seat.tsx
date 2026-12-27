import { BADGE_SRC, catalogItem, stoolSrc } from '../../../shared/cosmetics/loadout';
import { textHash } from '../../../shared/utils/seededRandom';
import { useEffect, useRef, type CSSProperties } from 'react';
import type { PublicSeatState } from '../../../shared/types/protocol';
import type { SeatActionEvent } from '../../hooks/useSeatActionEvents';
import { useNow } from '../../hooks/useNow';
import { fmtOnTable } from '../../../shared/utils/format';
import { AmountText } from './BetTag';
import { URGENT_SECS, secondsLeft } from '../../utils/turnTimerColor';
import TurnTimerRing, { RIM_VIEWBOX } from './TurnTimerRing';
import { MOTION } from '../../hooks/useSeatActionEvents';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { AWAY, seatFlag } from './seatFlag';
import { useCompetitiveTable } from '../competitive/competitiveContext';
import WinMoment from './WinMoment';
import type { WinLook } from './winLook';
import { shouldPlayWinMoment } from '../../cosmetics/winMoment';
import { useOthersFx } from '../../cosmetics/fxPrefs';
import { OPENS_PLAYER, useTablePlayers } from '../social/playerContext';

interface Props {
  seat: PublicSeatState;
  isMe: boolean;
  isActive: boolean;
  /** Has this seat won the hand, and how loud is that said? */
  win: WinLook | null;
  /** The stack as it lies on the cloth: a won pot counts once it has landed. */
  stack?: number;
  deadlineTs: number | null;
  timerSec: number;
  bigBlind: number;
  showBB: boolean;
  /** Click / tap / Enter on the hero's own name circle (pointerType '' for keyboard). */
  onOwnClick: (pointerType: string) => void;
  /** Hero sticker menu is open: the name circle lifts softly. */
  stickerOpen?: boolean;
  /** Live choreography events of this seat (the knock of a check, the win). */
  fx?: SeatActionEvent[];
  /** The hand is decided (showdown / won): the clock and the all-in disc step back. */
  handOver?: boolean;
  /** The status line stands right above this stool: the seconds stand at the lower end of the clock. */
  clockBelow?: boolean;
  /** Spectator view of a bot stool: click takes the seat over ("Platz übernehmen"). */
  onTakeOver?: () => void;
}

/** The last action is said by the callout beside the stool; the rest (fold, hand names, away) stands inside. */
const CALLOUT_FLAGS = new Set(['check', 'call', 'raise', 'allin']);
/** From this length on a word or a name takes the narrower letters. */
const LONG_WORD = 8;
const LONG_NAME = 8;

/**
 * The rim of a chip with six inlays (ui/Rim.tsx) in the measures of the stool, one inlay every 60 degrees. It lies under the
 * stool as a whole chip, so it grows out from behind it and no floor shows between the two while it springs.
 */
const WIN_RIM = { r: 57.3, inlay: { r: 52.3, width: 10, dash: '23.2 31.57' } };

/** Two wood-knock lifts of the stool, timed to the checkKnock double hit. */
const KNOCK_KEYFRAMES: Keyframe[] = [
  { transform: 'translateY(0px)', offset: 0 },
  { transform: 'translateY(-1.5px)', offset: 0.14 },
  { transform: 'translateY(0px)', offset: 0.26 },
  { transform: 'translateY(-1.5px)', offset: 0.6 },
  { transform: 'translateY(0px)', offset: 0.74 },
  { transform: 'translateY(0px)', offset: 1 },
];

/** The seat: an ivory disc in the rim of the player's league with name, stack and state, and the clock around it. */
export default function Seat({
  seat, isMe, isActive, win, stack = seat.stack, deadlineTs, timerSec, bigBlind, showBB, onOwnClick,
  fx = [], handOver = false, onTakeOver, stickerOpen = false, clockBelow = false,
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
  const secs = timed ? secondsLeft(deadlineTs, now) : 0;
  const urgent = timed && secs <= URGENT_SECS;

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
    win ? `is-winner is-win-${win}` : '',
    allin ? 'is-allin' : '',
    isMe && stickerOpen ? 'is-sticker-open' : '',
    onTakeOver ? 'can-take' : '',
    onAfk && !onTakeOver ? 'is-afk-kickable' : '',
    onOpen ? 'can-open' : '',
    onOpen && players?.shown === seat.playerId ? 'is-shown' : '',
  ]
    .filter(Boolean)
    .join(' ');

  // The win lands with the pot (60% into its glide); the equipped moment plays once per won showdown or big pot.
  const othersFx = useOthersFx();
  const winEvent = [...fx].reverse().find((e) => e.kind === 'win');
  const winDelay = winEvent ? winEvent.delay + MOTION.toWinner * 0.6 : 0;
  const winFx = seat.win && winEvent && shouldPlayWinMoment(winEvent, bigBlind) ? winEvent : undefined;

  const flag = seatFlag(seat);
  // The own hand is said in full beside the own seat (hud/HandReadout).
  const state = afk && !timed ? AWAY : flag && !CALLOUT_FLAGS.has(flag.kind) && !(isMe && flag.kind === 'hand') ? flag : null;
  const word = state?.text;
  const short = state?.short;
  const title = seat.isHost ? 'Host' : seat.title ? catalogItem(seat.title)?.nameDe : undefined;
  const stackText = fmtOnTable(stack, bigBlind, showBB);
  const ownClock = isMe && timed;
  /** What stands above the name and goes first on a small stool (portraitTable.css): a title, the hand, which is said at the
      cards too, and a word too wide for it. Fold and "Weg" stay longer than the stack. */
  const spareTop = word ? state?.kind === 'hand' || allin || (word.length >= LONG_WORD && !short) : true;
  /** What the seat shows, then what a press does. */
  const shown = [word ?? (allin ? undefined : title), seat.name, allin ? 'All-In' : stackText].filter(Boolean).join(' ');
  const press = isMe ? 'Sticker senden' : onTakeOver ? 'Platz übernehmen' : onAfk ? 'abstimmen' : onOpen ? 'ansehen' : undefined;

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
      title={onTakeOver ? 'Platz übernehmen' : seat.name}
      aria-label={press && `${isMe ? 'Dein Platz, ' : ''}${shown}: ${press}`}
      aria-haspopup={isMe ? 'menu' : onOpen ? 'dialog' : undefined}
      {...(onOpen ? OPENS_PLAYER : {})}
      aria-expanded={isMe ? stickerOpen : undefined}
    >
      {seat.isBot && !isMe && (onTakeOver || seat.reservedForPlayerId) && (
        <span className={`kyoto-takeover-hint${seat.reservedForPlayerId ? ' is-reserved' : ''}`} aria-hidden>
          {seat.reservedForPlayerId ? 'Reserviert' : 'Platz übernehmen'}
        </span>
      )}
      <div className="kyoto-seat-body" ref={bodyRef} style={win ? ({ '--win-at': `${winDelay}s` } as CSSProperties) : undefined}>
        <span className="kyoto-stool-shadow" aria-hidden />
        {/* Mounted on every stool: the turn hand-over is a cross-fade, never a hard mount / unmount. Under the stool, so
            the rim covers its inner edge. */}
        <TurnTimerRing deadlineTs={deadlineTs} timerSec={timerSec} active={isActive && !handOver} />
        {win && (
          <svg className="kyoto-win-rim" viewBox={RIM_VIEWBOX} data-qa="winner" aria-hidden>
            <circle className="kyoto-win-ring" cx="50" cy="50" r={WIN_RIM.r} />
            <circle className="kyoto-win-inlays" cx="50" cy="50" r={WIN_RIM.inlay.r} fill="none" strokeWidth={WIN_RIM.inlay.width} strokeDasharray={WIN_RIM.inlay.dash} />
          </svg>
        )}
        {/* Same box and same drawing area as the clock: a picture in a box of its own is moved to whole pixels by the
            browser, and the clock would run beside the rim. The rim steps back under the veil, the face changes its
            colour (fold, away, all-in); both only fade. */}
        <svg className="kyoto-stool-img" viewBox={RIM_VIEWBOX} aria-hidden>
          <image href={stoolSrc(seat.rim)} width="100" height="100" />
          <circle className="kyoto-stool-veil" cx="50" cy="50" r="49.6" />
          <circle className="kyoto-stool-face" cx="50" cy="50" r="41.75" />
        </svg>
        {seat.frame && !allin && !win && !isActive && (
          <span className="kyoto-seat-finish" data-finish={seat.frame} aria-hidden />
        )}
        {seat.badge && BADGE_SRC[seat.badge] && (
          <img className="kyoto-seat-badge" src={BADGE_SRC[seat.badge]} alt="" draggable={false} aria-hidden />
        )}
        {winFx && seat.win && (
          <WinMoment
            key={winFx.id}
            effect={seat.win}
            delay={winDelay}
            seed={textHash(`${winFx.handId ?? ''}:${seat.playerId}`)}
            subtle={!isMe && othersFx === 'subtle'}
          />
        )}
        <div className={`kyoto-stool-text${word || (title && !allin) ? ` has-top${spareTop ? ' has-spare-top' : ''}` : ''}`}>
          {word ? (
            <div className={`kyoto-player-action-tag is-${state?.kind}${word.length >= LONG_WORD ? ' is-wide' : ''}`} data-qa={state === AWAY ? 'afk-tag' : undefined}>
              {short ? (
                <>
                  <span className="kyoto-word-whole">{word}</span>
                  <span className="kyoto-word-short" aria-hidden>{short}</span>
                </>
              ) : word}
            </div>
          ) : (
            title && !allin && <span className={`kyoto-host${title.length >= LONG_WORD ? ' is-wide' : ''}${ownClock ? ' is-off' : ''}`} data-qa={seat.isHost ? undefined : 'seat-title'}>{title}</span>
          )}
          {/* On the own turn the seconds stand in the place of the own name and what is above it; both keep their lines. */}
          <div className={`kyoto-player-name${seat.name.length >= LONG_NAME ? ' is-long' : ''}${ownClock ? ' is-off' : ''}`}>{seat.name}</div>
          {ownClock && <span className={`kyoto-seat-secs tabular-nums${urgent ? ' is-urgent' : ''}`}>{secs}</span>}
          {allin ? (
            <div className="kyoto-allin-word">All-In</div>
          ) : (
            // Plain read-out: chips / BB is switched only at the top left. A click anywhere in the own name circle
            // falls through to the seat and opens the sticker menu.
            <div className={`kyoto-player-stack tabular-nums${stackText.length >= 11 ? ' is-xlong' : stackText.length >= 9 ? ' is-long' : stackText.length >= 7 ? ' is-wide' : stackText.length === 6 ? ' is-mid' : ''}`}>
              <AmountText text={stackText} />
            </div>
          )}
        </div>
        {timed && !isMe && !handOver && <span className={`kyoto-seat-clock tabular-nums${urgent ? ' is-urgent' : ''}${clockBelow ? ' is-below' : ''}`} aria-hidden>{secs}</span>}
      </div>
    </div>
  );
}
