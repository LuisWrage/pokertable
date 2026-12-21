import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MutableRefObject } from 'react';
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'framer-motion';
import type { PublicTableState } from '../../types/protocol';
import { buildPlayerStackChips, type ChipColumn } from '../../utils/chipBreakdown';
import { MOTION, slideSeconds, type SeatActionEvent } from '../../hooks/useSeatActionEvents';
import type { OwnGlide } from '../../hooks/useBetDraft';
import ChipStack, { type ChipVariant } from './ChipStack';
import type { ChipSkinId } from '../../cosmetics/loadout';
import { STAGE_H_CQW, type CenterLayout, type Pt, type SlotLayout } from './layout';

/** Weighted tabletop glide (spec): no overshoot, no bounce. */
export const EASE_GLIDE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export interface Flight {
  /** Pot -> seat flights (win, uncalled return) are bound to this room, hand and seat holder. */
  winner?: Pick<WinLabel, 'roomCode' | 'handId' | 'playerId' | 'seatIndex'>;
  id: number;
  amount: number;
  variant: ChipVariant;
  /** Chip set of the seat whose chips fly (bets and collects); pot flights stay neutral like the pot. */
  skin?: ChipSkinId;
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
  /** Progress (0..1) at which the fade-out starts; default 0.82. */
  fadeFrom?: number;
  /**
   * Community cards (stage %): where no curve can lead around them (a bet right above the middle card), the pile
   * dissolves at their edge and comes back behind them. It is never drawn on a card.
   */
  avoid?: Box;
  /** Control point of a curved path (stage %): the pile bends around the community cards instead of crossing them. */
  via?: Pt;
}

type Box = { left: number; right: number; top: number; bottom: number };

/** Stage-% box of the five community cards of a board geometry. */
export function boardBoxOf(geom: { centerX: number; centerY: number; cardWidthPct: number; gapPct: number }, stageHCqw: number): Box {
  const w = 5 * geom.cardWidthPct + 4 * geom.gapPct;
  const h = ((geom.cardWidthPct * 196) / 140 / stageHCqw) * 100;
  return { left: geom.centerX - w / 2, right: geom.centerX + w / 2, top: geom.centerY - h / 2, bottom: geom.centerY + h / 2 };
}

const bez = (a: number, c: number, b: number, t: number) => (1 - t) * (1 - t) * a + 2 * t * (1 - t) * c + t * t * b;

/** True when the curve from -> (via) -> to passes through `box` grown by `air` (sampled). */
export function pathCrosses(from: Pt, to: Pt, box: Box, air: number, via?: Pt): boolean {
  for (let i = 1; i < 24; i++) {
    const t = i / 24;
    const x = via ? bez(from.x, via.x, to.x, t) : from.x + (to.x - from.x) * t;
    const y = via ? bez(from.y, via.y, to.y, t) : from.y + (to.y - from.y) * t;
    if (x > box.left - air && x < box.right + air && y > box.top - air && y < box.bottom + air) return true;
  }
  return false;
}

/**
 * Control point that leads a pot share around the nearer end of the community cards, or undefined when the
 * straight glide already misses them. `airCqw`: half a chip pile plus a little room.
 */
export function routeAroundBoard(from: Pt, to: Pt, box: Box | undefined, stageHCqw = STAGE_H_CQW, airCqw = 1.7): Pt | undefined {
  const airX = airCqw;
  const airY = (airCqw / stageHCqw) * 100;
  if (!box) return undefined;
  // Start and end (a bet spot, the pot pile) may lie close to the cards; only the way between them counts.
  const hit = (via?: Pt) => {
    for (let i = 3; i <= 29; i++) {
      const t = i / 32;
      const x = via ? bez(from.x, via.x, to.x, t) : from.x + (to.x - from.x) * t;
      const y = via ? bez(from.y, via.y, to.y, t) : from.y + (to.y - from.y) * t;
      if (x > box.left - airX && x < box.right + airX && y > box.top - airY && y < box.bottom + airY) return true;
    }
    return false;
  };
  if (!hit()) return undefined;
  const cy = (box.top + box.bottom) / 2;
  const mid = (from.x + to.x) / 2;
  const sides = mid <= (box.left + box.right) / 2 ? [-1, 1] : [1, -1];
  for (const side of sides) {
    const edge = side < 0 ? box.left - airX : box.right + airX;
    // Push the control point outwards until the whole curve clears the cards.
    for (let k = 1; k <= 22; k++) {
      const via = { x: edge + side * k * 2.5, y: cy };
      if (!hit(via)) return via;
    }
  }
  return undefined;
}

export interface WinLabel {
  roomCode: string;
  handId: string;
  playerId: string;
  id: number;
  seatIndex: number;
  /** Pot share. */
  amount: number;
  /** Net result of the hand ("+N"); only displayed for a positive result. */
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
  const scope = useRef({ room: state.roomCode, hand: state.handId });

  useEffect(
    () => () => {
      for (const t of timers.current) window.clearTimeout(t);
      timers.current = [];
      if (potTimer.current !== null) window.clearTimeout(potTimer.current);
    },
    [],
  );

  useIsoLayoutEffect(() => {
    if (scope.current.hand !== state.handId || scope.current.room !== state.roomCode) {
      scope.current = { room: state.roomCode, hand: state.handId };
      for (const timer of timers.current) window.clearTimeout(timer);
      timers.current = [];
      if (potTimer.current !== null) window.clearTimeout(potTimer.current);
      potTimer.current = null;
      setFlights([]);
      setBetHold({});
      setWinLabels([]);
    }
    const later = (ms: number, fn: () => void) => {
      timers.current.push(window.setTimeout(fn, ms));
    };
    const fresh = events.filter((e) => e.id > seenRef.current);
    if (fresh.length > 0) seenRef.current = Math.max(...fresh.map((e) => e.id));

    const next: Flight[] = [];
    const holds: Record<number, number> = {};
    let potLandS = -1;
    let returned: { amount: number; startS: number } | null = null;

    for (const ev of fresh) {
      const slot = slotOf(ev.seatIndex);
      if (!slot) continue;
      const seat = state.seats[ev.seatIndex];
      const slide = slideSeconds(ev);
      const skin = seat && seat.playerId === ev.playerId ? seat.chips : undefined;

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
              skin,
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
            skin,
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
          skin,
          from: slot.betChips,
          to: center.potChips,
          delay: ev.delay,
          duration,
          arc: 0,
          fadeOut: true,
          via: routeAroundBoard(slot.betChips, center.potChips, center.boardBox, center.stageHCqw),
          avoid: center.boardBox,
        });
        potLandS = Math.max(potLandS, ev.delay + duration);
        continue;
      }

      if (ev.kind === 'return') {
        // The unmatched top leaves the pot once and lands on its owner's stack. No rim, no WIN, no +N.
        if (ev.handId !== state.handId || ev.roomCode !== state.roomCode || seat?.playerId !== ev.playerId) continue;
        const duration = reduce ? REDUCED_S : MOTION.toWinner;
        next.push({
          id: idRef.current++,
          amount: ev.amount,
          variant: 'centerPot',
          winner: { handId: ev.handId, roomCode: ev.roomCode, playerId: ev.playerId, seatIndex: ev.seatIndex },
          from: center.potChips,
          to: slot.stackChips,
          delay: ev.delay,
          duration,
          arc: reduce ? 0 : 1.1,
          hiddenBeforeStart: true,
          fadeOut: true,
          via: routeAroundBoard(center.potChips, slot.stackChips, center.boardBox, center.stageHCqw),
          avoid: center.boardBox,
          fadeFrom: center.winFadeFrom,
        });
        returned = { amount: ev.amount, startS: ev.delay };
        continue;
      }

      if (ev.kind === 'win') {
        if (ev.handId !== state.handId || ev.roomCode !== state.roomCode || seat?.playerId !== ev.playerId) continue;
        const winner = { handId: ev.handId, roomCode: ev.roomCode, playerId: ev.playerId, seatIndex: ev.seatIndex };
        const duration = reduce ? REDUCED_S : MOTION.toWinner;
        next.push({
          id: idRef.current++,
          amount: ev.amount,
          variant: 'centerPot',
          winner,
          from: center.potChips,
          to: slot.stackChips,
          delay: ev.delay,
          duration,
          arc: reduce ? 0 : 1.4,
          hiddenBeforeStart: true,
          fadeOut: true,
          via: routeAroundBoard(center.potChips, slot.stackChips, center.boardBox, center.stageHCqw),
          avoid: center.boardBox,
          fadeFrom: center.winFadeFrom,
        });
        const labelId = idRef.current++;
        // Lands together with the potWin cascade (played at 60% of the glide in useSeatActionEvents).
        const showAt = (ev.delay + duration * 0.6) * 1000;
        const { amount, net } = ev;
        if (net === undefined || net <= 0) continue;
        later(showAt, () => setWinLabels((l) => [...l, { id: labelId, ...winner, amount, net }]));
        later(showAt + WIN_LABEL_MS, () => setWinLabels((l) => l.filter((x) => x.id !== labelId)));
      }
    }

    if (next.length > 0) setFlights((f) => [...f, ...next]);
    if (Object.keys(holds).length > 0) setBetHold((h) => ({ ...h, ...holds }));

    // Centre pot: wait for the sweep, then show the new total and light the plate once.
    if (potLandS >= 0) {
      if (potTimer.current !== null) window.clearTimeout(potTimer.current);
      const target = collected;
      // With an uncalled return the swept total shows first, then the return lifts off and the pot drops to the
      // contested amount (collected no longer contains it).
      const shownFirst = returned ? target + returned.amount : target;
      potTimer.current = window.setTimeout(() => {
        potTimer.current = null;
        setPotShown(shownFirst);
        if (shownFirst > 0) setPotPulse((n) => n + 1);
      }, potLandS * 1000);
      if (returned) later(Math.max(potLandS, returned.startS) * 1000 + 1, () => setPotShown(target));
    } else if (potTimer.current === null) {
      setPotShown(collected);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, collected, state.roomCode, state.handId]);

  const removeFlight = useCallback((id: number) => setFlights((f) => f.filter((x) => x.id !== id)), []);
  const current = (w: NonNullable<Flight['winner']>) => w.roomCode === state.roomCode &&
    w.handId === state.handId && state.seats[w.seatIndex]?.playerId === w.playerId;
  return { flights: flights.filter(f => !f.winner || current(f.winner)),
    winLabels: winLabels.filter(current), betHold, potShown, potPulse, removeFlight };
}

/** One chip pile gliding between two stage anchors (transform + opacity only). */
function FlightPile({ f, onDone, stageH }: { f: Flight; onDone: (id: number) => void; stageH: number }) {
  const p = useMotionValue(0);
  const [started, setStarted] = useState(f.delay <= 0);
  const dx = f.to.x - f.from.x;
  const dy = (f.to.y - f.from.y) * (stageH / 100);
  // Curved path (pot share around the community cards): quadratic curve through the control point, no extra arc.
  const vx = f.via ? f.via.x - f.from.x : 0;
  const vy = f.via ? (f.via.y - f.from.y) * (stageH / 100) : 0;
  const x = useTransform(p, (v) => `${f.via ? bez(0, vx, dx, v) : dx * v}cqw`);
  const y = useTransform(p, (v) => `${f.via ? bez(0, vy, dy, v) : dy * v - 4 * f.arc * v * (1 - v)}cqw`);
  const fadeFrom = f.fadeFrom ?? 0.82;
  const fadeLen = Math.min(0.18, 1 - fadeFrom);
  // 0 on the community cards, 1 from 2.2cqw outside of them (both in cqw, so the ramp is as wide in x as in y).
  const clear = (v: number): number => {
    const b = f.avoid;
    if (!b) return 1;
    const px = f.from.x + (f.via ? bez(0, vx, dx, v) : dx * v);
    const py = (f.from.y * stageH) / 100 + (f.via ? bez(0, vy, dy, v) : dy * v);
    const ox = Math.max(b.left - px, px - b.right, 0);
    const oy = Math.max((b.top * stageH) / 100 - py, py - (b.bottom * stageH) / 100, 0);
    return Math.max(0, Math.min(1, (Math.hypot(ox, oy) - 1.5) / 0.9));
  };
  const opacity = useTransform(p, (v) => (f.fadeOut && v > fadeFrom ? Math.max(0, 1 - (v - fadeFrom) / fadeLen) : 1) * clear(v));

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
      <ChipStack amount={amount} variant={f.variant} skin={f.skin} columns={f.column ? [f.column] : undefined} />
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
