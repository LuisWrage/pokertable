import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MutableRefObject } from 'react';
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'framer-motion';
import type { PublicTableState } from '../../types/protocol';
import { buildPlayerStackChips, type ChipColumn } from '../../utils/chipBreakdown';
import { MOTION, slideSeconds, type SeatActionEvent } from '../../hooks/useSeatActionEvents';
import type { OwnGlide } from '../../hooks/useBetDraft';
import ChipStack, { type ChipVariant } from './ChipStack';
import { STAGE_H_CQW, type CenterLayout, type Pt, type SlotLayout } from './layout';

/** Weighted tabletop glide (spec): no overshoot, no bounce. */
export const EASE_GLIDE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export interface Flight {
  id: number;
  amount: number;
  variant: ChipVariant;
  /** Renders exactly this one column (all-in push), centred on the flight anchor. */
  column?: ChipColumn;
  /** Amount shown at the origin while the flight waits for its delay (defaults to `amount`). */
  preAmount?: number;
  from: Pt;
  to: Pt;
  delay: number;
  duration: number;
  /** Peak height of the arc in cqw (0 = straight glide). */
  arc: number;
  /** Invisible until the flight starts (pot share leaving a pot that has already been cleared). */
  hiddenBeforeStart?: boolean;
  /** Fade out over the last stretch instead of handing over to a pile at the target. */
  fadeOut: boolean;
}

export interface WinLabel {
  id: number;
  seatIndex: number;
  /** Pot share. */
  amount: number;
  /** Net result of the hand ("+N"); the pot share when the hand was not net positive. */
  net: number;
}

/** "+N" stays this long (it rises, rests, then fades within this window). */
export const WIN_LABEL_MS = 2200;
const REDUCED_S = 0.12;

/** Stage-% offset of a chip column inside its cluster (cluster offsets are 1440px-stage pixels). */
function columnOffset(col: ChipColumn): Pt {
  return { x: (col.offsetX / 1440) * 100, y: (col.offsetY / 810) * 100 };
}

interface Result {
  flights: Flight[];
  winLabels: WinLabel[];
  /** Bet pile amount to show per seat while chips are still sliding in (absent = live amount). */
  betHold: Record<number, number>;
  /** Collected centre-pot amount to show (lags behind until the street sweep lands). */
  potShown: number;
  /** Increments each time a street sweep lands in the pot (pot plate light pulse). */
  potPulse: number;
  removeFlight: (id: number) => void;
}

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/**
 * Turns seat action events into physical chip motion:
 * - call / blind: chips slide in a light arc from the stack to the betting zone (260ms)
 * - bet / raise: energetic push from the stack to the betting zone (240ms)
 * - all-in: every stack column slides in, staggered 35ms per column
 * - street change: every bet pile glides into the centre pot (340ms), then the pot plate lights up
 * - hand end: the pot glides to the winner's stack (420ms), then "+N" rises above it
 * - the hero's own drag / staged commit (`ownGlide`): those chips already glide from the drop point, so the
 *   echoed stack -> bet flight is skipped and the bet pile only waits until that glide has landed
 */
export function useChipFlights(
  state: PublicTableState,
  events: SeatActionEvent[],
  slotOf: (seatIndex: number) => SlotLayout | undefined,
  center: CenterLayout,
  ownGlide?: MutableRefObject<OwnGlide | null>,
): Result {
  const reduce = useReducedMotion() ?? false;
  const betSum = state.seats.reduce((sum, s) => sum + (s ? s.currentBet : 0), 0);
  const collected = Math.max(0, state.potTotal - betSum);

  const [flights, setFlights] = useState<Flight[]>([]);
  const [winLabels, setWinLabels] = useState<WinLabel[]>([]);
  const [betHold, setBetHold] = useState<Record<number, number>>({});
  const [potShown, setPotShown] = useState(collected);
  const [potPulse, setPotPulse] = useState(0);
  const seenRef = useRef(0);
  const idRef = useRef(1);
  const timers = useRef<number[]>([]);
  const potTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      for (const t of timers.current) window.clearTimeout(t);
      timers.current = [];
      if (potTimer.current !== null) window.clearTimeout(potTimer.current);
    },
    [],
  );

  useIsoLayoutEffect(() => {
    const later = (ms: number, fn: () => void) => {
      timers.current.push(window.setTimeout(fn, ms));
    };
    const fresh = events.filter((e) => e.id > seenRef.current);
    if (fresh.length > 0) seenRef.current = Math.max(...fresh.map((e) => e.id));

    const next: Flight[] = [];
    const holds: Record<number, number> = {};
    let potLandS = -1;

    for (const ev of fresh) {
      const slot = slotOf(ev.seatIndex);
      if (!slot) continue;
      const seat = state.seats[ev.seatIndex];
      const slide = slideSeconds(ev);

      if (slide > 0 && ev.amount > 0) {
        const liveBet = seat && seat.playerId === ev.playerId ? seat.currentBet : 0;
        const own = ownGlide?.current;
        if (own && own.seatIndex === ev.seatIndex && performance.now() - own.at < own.ms + 1500) {
          ownGlide.current = null;
          const remain = own.at + own.ms - performance.now();
          if (remain > 0 && liveBet > 0) {
            holds[ev.seatIndex] = Math.max(0, liveBet - ev.amount);
            const seatIndex = ev.seatIndex;
            later(remain, () =>
              setBetHold((h) => {
                const rest = { ...h };
                delete rest[seatIndex];
                return rest;
              }),
            );
          }
          continue;
        }
        if (reduce) continue; // reduced motion: piles simply update in place
        if (liveBet > 0) {
          holds[ev.seatIndex] = Math.max(0, liveBet - ev.amount);
          const seatIndex = ev.seatIndex;
          later((ev.delay + slide) * 1000, () =>
            setBetHold((h) => {
              const rest = { ...h };
              delete rest[seatIndex];
              return rest;
            }),
          );
        }
        if (ev.kind === 'allin') {
          const cols = buildPlayerStackChips(ev.stackBefore, ev.seatIndex);
          cols.forEach((col, i) => {
            const off = columnOffset(col);
            next.push({
              id: idRef.current++,
              amount: col.denomination * col.count,
              variant: 'playerStack',
              column: { ...col, offsetX: 0, offsetY: 0 },
              from: { x: slot.stackChips.x + off.x, y: slot.stackChips.y + off.y },
              to: { x: slot.betChips.x + off.x * 0.6, y: slot.betChips.y + off.y * 0.6 },
              delay: ev.delay + i * MOTION.allinColumnStagger,
              duration: MOTION.betPush,
              arc: 0.5,
              fadeOut: false,
            });
          });
        } else {
          const push = ev.kind === 'bet' || ev.kind === 'raise';
          next.push({
            id: idRef.current++,
            amount: ev.amount,
            variant: 'streetBet',
            from: slot.stackChips,
            to: slot.betChips,
            delay: ev.delay,
            duration: push ? MOTION.betPush : MOTION.callSlide,
            arc: push ? 0.5 : 1.1,
            fadeOut: false,
          });
        }
        continue;
      }

      if (ev.kind === 'collect') {
        const duration = reduce ? REDUCED_S : MOTION.collect;
        // A closing call/raise of this seat is still sliding in: show what was already there.
        const sliding = fresh.find((e) => e.seatIndex === ev.seatIndex && slideSeconds(e) > 0 && e.amount > 0);
        next.push({
          id: idRef.current++,
          amount: ev.amount,
          preAmount: sliding && !reduce ? Math.max(0, ev.amount - sliding.amount) : ev.amount,
          variant: 'streetBet',
          from: slot.betChips,
          to: center.potChips,
          delay: ev.delay,
          duration,
          arc: 0,
          fadeOut: true,
        });
        potLandS = Math.max(potLandS, ev.delay + duration);
        continue;
      }

      if (ev.kind === 'win') {
        const duration = reduce ? REDUCED_S : MOTION.toWinner;
        next.push({
          id: idRef.current++,
          amount: ev.amount,
          variant: 'centerPot',
          from: center.potChips,
          to: slot.stackChips,
          delay: ev.delay,
          duration,
          arc: reduce ? 0 : 1.4,
          hiddenBeforeStart: true,
          fadeOut: true,
        });
        const labelId = idRef.current++;
        // Lands together with the potWin cascade (played at 60% of the glide in useSeatActionEvents).
        const showAt = (ev.delay + duration * 0.6) * 1000;
        const { seatIndex, amount } = ev;
        const net = ev.net ?? amount;
        later(showAt, () => setWinLabels((l) => [...l, { id: labelId, seatIndex, amount, net }]));
        later(showAt + WIN_LABEL_MS, () => setWinLabels((l) => l.filter((x) => x.id !== labelId)));
      }
    }

    if (next.length > 0) setFlights((f) => [...f, ...next]);
    if (Object.keys(holds).length > 0) setBetHold((h) => ({ ...h, ...holds }));

    // Centre pot: wait for the sweep, then show the new total and light the plate once.
    if (potLandS >= 0) {
      if (potTimer.current !== null) window.clearTimeout(potTimer.current);
      const target = collected;
      potTimer.current = window.setTimeout(() => {
        potTimer.current = null;
        setPotShown(target);
        if (target > 0) setPotPulse((n) => n + 1);
      }, potLandS * 1000);
    } else if (potTimer.current === null) {
      setPotShown(collected);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, collected]);

  const removeFlight = useCallback((id: number) => setFlights((f) => f.filter((x) => x.id !== id)), []);
  return { flights, winLabels, betHold, potShown, potPulse, removeFlight };
}

/** One chip pile gliding between two stage anchors (transform + opacity only). */
function FlightPile({ f, onDone, stageH }: { f: Flight; onDone: (id: number) => void; stageH: number }) {
  const p = useMotionValue(0);
  const [started, setStarted] = useState(f.delay <= 0);
  const dx = f.to.x - f.from.x;
  const dy = (f.to.y - f.from.y) * (stageH / 100);
  const x = useTransform(p, (v) => `${dx * v}cqw`);
  const y = useTransform(p, (v) => `${dy * v - 4 * f.arc * v * (1 - v)}cqw`);
  const opacity = useTransform(p, (v) => (f.fadeOut && v > 0.82 ? Math.max(0, (1 - v) / 0.18) : 1));

  useEffect(() => {
    const t = f.delay > 0 ? window.setTimeout(() => setStarted(true), f.delay * 1000) : null;
    const controls = animate(p, 1, {
      duration: f.duration,
      delay: f.delay,
      ease: EASE_GLIDE,
      onComplete: () => onDone(f.id),
    });
    return () => {
      if (t !== null) window.clearTimeout(t);
      controls.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!started && f.hiddenBeforeStart) return null;
  const amount = started ? f.amount : f.preAmount ?? f.amount;
  return (
    <motion.div className="kyoto-flight" style={{ left: `${f.from.x}%`, top: `${f.from.y}%`, x, y, opacity }}>
      <ChipStack amount={amount} variant={f.variant} columns={f.column ? [f.column] : undefined} />
    </motion.div>
  );
}

interface LayerProps {
  flights: Flight[];
  onDone: (id: number) => void;
  /** Stage height in cqw (16:9 table: 56.25; the portrait phone table passes its own). */
  stageHCqw?: number;
}

/** Animates chip piles between stage anchors; each pile is positioned once and moved by transform. */
export default function ChipFlightLayer({ flights, onDone, stageHCqw = STAGE_H_CQW }: LayerProps) {
  return (
    <>
      {flights.map((f) => (
        <FlightPile key={f.id} f={f} onDone={onDone} stageH={stageHCqw} />
      ))}
    </>
  );
}
