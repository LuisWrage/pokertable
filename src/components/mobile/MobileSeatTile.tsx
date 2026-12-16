import { useEffect, useRef, useState } from 'react';
import type { PublicSeatState } from '../../types/protocol';
import type { SeatActionEvent } from '../../hooks/useSeatActionEvents';
import { MOTION } from '../../hooks/useSeatActionEvents';
import { TURN_TIMER_FAST_PULSE, getTurnTimerColor } from '../../utils/turnTimerColor';
import { nextTurnRingState, paintedProgress, turnProgress, type TurnRingState } from '../../utils/turnHandoff';
import { fmtAmount } from '../common/format';
import { AmountText } from '../table/BetTag';
import { useCompetitiveTable } from '../competitive/competitiveContext';
import { LineIcon } from '../competitive/CompIcon';

/**
 * Turn timer along the rounded tile edge: one `<rect rx="10">` with pathLength 100 that runs down at 60 fps
 * (requestAnimationFrame, no React render per frame) and shifts white -> yellow -> orange -> red with a soft glow
 * (getTurnTimerColor, the same interpolation as the desktop ring). Two identical layers carry the calm / fast
 * breathing pulse and cross-fade in the last 20 %.
 *
 * The ring is a path that starts exactly at 12 o'clock (top centre) and runs clockwise with round caps, 2.2 wide.
 * It stays mounted on every tile: off the clock it keeps its last progress and fades out (utils/turnHandoff.ts).
 */
export function TileTimerRing({ deadlineTs, timerSec, active = true }: { deadlineTs: number | null; timerSec: number; active?: boolean }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const arcs = useRef<Array<SVGPathElement | null>>([]);
  const lastPainted = useRef<number | null>(null);
  const [ring, setRing] = useState<TurnRingState>(() => nextTurnRingState('never', active));
  const nextRing = nextTurnRingState(ring, active);
  if (nextRing !== ring) setRing(nextRing);
  // The path needs real pixels (a rect with 12 o'clock start cannot be written in percent).
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const measure = () => {
      const w = Math.round(svg.clientWidth);
      const h = Math.round(svg.clientHeight);
      if (w > 0 && h > 0) setBox((b) => (b && b.w === w && b.h === h ? b : { w, h }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(svg);
    return () => ro.disconnect();
  }, []);
  const d = box ? tileRingPath(box.w, box.h, 10) : '';

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    let raf = 0;
    let lastFast: boolean | null = null;
    const paint = () => {
      const p = paintedProgress(active, turnProgress(deadlineTs, timerSec, Date.now()), lastPainted.current);
      lastPainted.current = p;
      const color = getTurnTimerColor(p);
      const offset = String(100 * (1 - p));
      for (const arc of arcs.current) {
        if (!arc) continue;
        arc.setAttribute('stroke-dashoffset', offset);
        arc.style.stroke = color.css;
      }
      svg.style.filter = color.glowFine;
      const fast = active && deadlineTs !== null && p <= TURN_TIMER_FAST_PULSE;
      if (active && fast !== lastFast) {
        svg.classList.toggle('is-fast', fast);
        lastFast = fast;
      }
      if (active && deadlineTs !== null && p > 0) raf = window.requestAnimationFrame(paint);
    };
    paint();
    return () => window.cancelAnimationFrame(raf);
  }, [deadlineTs, timerSec, active, d]);

  const arc = (i: number) => (
    <path
      ref={(el) => {
        arcs.current[i] = el;
      }}
      className="m-tile-timer-arc"
      d={d}
      fill="none"
      strokeWidth="2.2"
      strokeLinecap="round"
      pathLength={100}
      strokeDasharray="100"
      strokeDashoffset={0}
    />
  );

  return (
    <svg
      ref={svgRef}
      className={`m-tile-timer is-${ring} ${active && deadlineTs === null ? 'is-idle' : ''}`}
      data-qa={active ? 'turn-timer-ring' : undefined}
      data-turn={ring}
      aria-hidden
    >
      {d && (
        <>
          <path className="m-tile-timer-track" d={d} fill="none" strokeWidth="1.6" />
          <g className="m-tile-timer-layer is-calm">{arc(0)}</g>
          <g className="m-tile-timer-layer is-fast">{arc(1)}</g>
        </>
      )}
    </svg>
  );
}

/** Rounded rect outline as one path that starts at 12 o'clock (top centre) and runs clockwise. */
export function tileRingPath(w: number, h: number, r: number): string {
  const rr = Math.min(r, w / 2, h / 2);
  return [
    `M ${w / 2} 0`,
    `H ${w - rr}`,
    `A ${rr} ${rr} 0 0 1 ${w} ${rr}`,
    `V ${h - rr}`,
    `A ${rr} ${rr} 0 0 1 ${w - rr} ${h}`,
    `H ${rr}`,
    `A ${rr} ${rr} 0 0 1 0 ${h - rr}`,
    `V ${rr}`,
    `A ${rr} ${rr} 0 0 1 ${rr} 0`,
    'Z',
  ].join(' ');
}

/** Longest stack text (characters) that still fits beside "· Fold" on one tile line. */
const FOLD_TAG_INLINE_MAX = 5;

interface Props {
  seat: PublicSeatState;
  /** The hero's own wide status tile (name left, stack right). */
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
  /** Spectator view of a bot tile: a tap takes the seat over. */
  onTakeOver?: () => void;
}

/**
 * Kyoto seat tile (portrait phone): a compact rounded basalt plate with a warm hinoki hairline, the name on line 1
 * and the stack (IBM Plex Mono, tabular) on line 2. Fold darkens the plate but keeps it opaque; the winner gets an
 * emerald edge; the player on the clock gets the rect timer ring along the edge.
 */
export default function MobileSeatTile({
  seat, isMe, isActive, isWinner, deadlineTs, timerSec, bigBlind, showBB, fx = [], handOver = false, onTakeOver,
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
    onTakeOver ? 'can-take' : '',
    !isMe && !onTakeOver && seat.competitive?.isAfk ? 'is-afk-kickable' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const stack = fmtAmount(seat.stack, bigBlind, showBB);
  const compTable = useCompetitiveTable();
  const afk = !!seat.competitive?.isAfk;
  const onClick = isMe
    ? undefined
    : onTakeOver ??
      (compTable && afk
        ? () => {
            const el = document.querySelector(`[data-seat-tile="${seat.seatIndex}"]`);
            if (el) compTable.onAfkSeat(seat.seatIndex, el.getBoundingClientRect());
          }
        : undefined);
  const tag = folded ? 'Fold' : allin ? 'All-in' : away ? 'Weg' : null;
  // Folded: the dimmed stack and its "Fold" label never share a squeezed line. Short stacks keep the label on
  // the stack line with a clear gap; long ones move it up beside the name.
  const tagUp = folded && !isMe && stack.length > FOLD_TAG_INLINE_MAX;

  return (
    <div
      className={classes}
      data-qa="seat"
      data-seat-tile={seat.seatIndex}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => { if (e.key === 'Enter') onClick(); } : undefined}
      aria-label={onTakeOver ? `Platz von ${seat.name} übernehmen` : seat.name}
    >
      <TileTimerRing deadlineTs={deadlineTs} timerSec={timerSec} active={isActive && !handOver} />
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
        </div>
      ) : (
        <>
          <div className="m-tile-line1">
            {seat.isBot && !seat.isSimulatedOpponent && !tagUp && <span className="m-tile-bot">Bot</span>}
            {afk && (
              <span className="kc-afk-tag is-tile" data-qa="afk-tag">
                <LineIcon name="afk" size={12} />
                AFK
              </span>
            )}
            <span className="m-tile-name">{seat.name}</span>
            {tag && tagUp && <span className="m-tile-tag is-fold">{tag}</span>}
          </div>
          <div className="m-tile-line2">
            <span className="m-tile-stack tabular-nums">
              <AmountText text={stack} />
            </span>
            {tag && !tagUp && <span className={`m-tile-tag ${folded ? 'is-fold' : ''}`}>{tag}</span>}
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
