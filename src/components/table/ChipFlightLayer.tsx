import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type MutableRefObject } from 'react';
import { animate, motion, useMotionValue, useTransform } from 'framer-motion';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import type { PublicTableState } from '../../../shared/types/protocol';
import {
  POT_PILE_MAX,
  POT_SEED,
  betSeed,
  buildStackPile,
  pileColumns,
  tableChips,
  type ChipColumn,
  type ChipCount,
  type PileMax,
} from '../../utils/chipBreakdown';
import { chipsAt, useChipLedger } from '../../utils/chipLedger';
import { MOTION, diffSeatActions, slideSeconds, type SeatActionEvent } from '../../hooks/useSeatActionEvents';
import type { ChipSkinId } from '../../../shared/cosmetics/loadout';
import type { OwnGlide } from '../../hooks/useBetDraft';
import type { ChipVariant } from './ChipStack';
import { DUR } from '../ui/motion';
import GlidingChips from './GlidingChips';
import { STAGE_H_CQW, type CenterLayout, type Pt, type SlotLayout } from './layout';

/** Weighted tabletop glide (spec): no overshoot, no bounce. */
export const EASE_GLIDE: [number, number, number, number] = [0.22, 1, 0.36, 1];

/** Chips pushed across the cloth: a short start, then friction. The first frame never jumps. */
const EASE_CHIP: [number, number, number, number] = [0.34, 0.08, 0.2, 1];
/** A landed pile stays this long on top of the pile that takes over and cross-fades into it (s). */
const HANDOVER_S = 0.12;

interface Flight {
  /** Pot -> seat flights (win, uncalled return) are bound to this room, hand and seat holder. */
  winner?: Pick<WinLabel, 'roomCode' | 'handId' | 'playerId' | 'seatIndex'>;
  id: number;
  variant: ChipVariant;
  /** Exactly the chips that lie at the origin before and at the target afterwards. */
  columns: ChipColumn[];
  /** Chip set they are drawn with: the player's own, the pot's on the way to a winner. */
  skin: ChipSkinId | undefined;
  /** Resting piles the chips leave and join: every colour starts and lands on its own column of them. */
  start?: ChipColumn[];
  end?: ChipColumn[];
  from: Pt;
  to: Pt;
  delay: number;
  duration: number;
  /** Peak height of the arc in cqw (0 = straight glide). */
  arc: number;
  /** Invisible until the flight starts (pot share leaving a pot that has already been cleared). */
  hiddenBeforeStart?: boolean;
  /** Shown at the origin for `preFor` seconds: then the seat's last call has landed on the pile about to be swept. */
  preColumns?: ChipColumn[];
  preFor?: number;
  /** Stays this long (s) after landing, until the other chips of the same move are there as well. */
  rest?: number;
  /** The pile slides below the community cards: never over a card, never around them, never gone for a moment. */
  under?: boolean;
  /** Joins chips that lie (or land) there: its own ground shadow fades on the last stretch, or they add up to black. */
  joins?: boolean;
}

interface WinLabel {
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

const REDUCED_S = DUR.calm;

/** A street bet: at most two columns, as high as the spot allows. */
export const betPileMax = (slot: SlotLayout): PileMax => ({ columns: 2, perColumn: slot.betPerColumn });

interface Result {
  flights: Flight[];
  winLabels: WinLabel[];
  /** Bet pile amount to show per seat while chips are still sliding in (absent = live amount). */
  betHold: Record<number, number>;
  /** Chips of a seat's bet spot (`amount`: the shown bet, live or held), counted once and never exchanged. */
  betChips: (seatIndex: number, amount: number) => ChipCount;
  /** Collected chips in the middle (lag behind until the street sweep lands, gone once they fly to the winner). */
  potPile: ChipColumn[];
  /** Chip set of those chips. */
  potSkin: ChipSkinId | undefined;
  /** Increments each time a street sweep lands in the pot (pot plate light pulse). */
  potPulse: number;
  /** Stack to show per seat while a pot share is still on its way to it (absent = live stack). */
  stackHold: Record<number, number>;
  removeFlight: (id: number) => void;
}

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/**
 * Turns seat action events into physical chip motion:
 * - call / blind: chips slide in a light arc from the stack to the betting zone (260ms)
 * - bet / raise: energetic push from the stack to the betting zone (240ms)
 * - all-in: the whole stack slides in, staggered 35ms per column
 * - street change: every bet pile glides into the centre pot (340ms), then the pot plate lights up
 * - hand end: the pot glides to the winner's stack (420ms), then "+N" stands beside the stool
 * - the hero's own drag / staged commit (`ownGlide`): those chips already glide from the drop point, so the
 *   echoed stack -> bet flight is skipped and the bet pile only waits until that glide has landed
 */
export function useChipFlights(
  state: PublicTableState,
  events: SeatActionEvent[],
  slotOf: (seatIndex: number) => SlotLayout | undefined,
  center: CenterLayout,
  opts: {
    ownGlide?: MutableRefObject<OwnGlide | null>;
    /** The stack drawn in front of a seat where it is not the plain pile (hero row of the 16:9 table). */
    stackPile?: (seatIndex: number, stack: number) => ChipColumn[] | undefined;
  } = {},
): Result {
  const reduce = useReducedMotion();
  const { ownGlide } = opts;
  const stackPile = (seatIndex: number, stack: number) =>
    opts.stackPile?.(seatIndex, stack) ?? buildStackPile(stack, tableChips(state.config.smallBlind, state.config.bigBlind), seatIndex);
  const book = useChipLedger(state, { stackPile, own: ownGlide?.current });
  const potMax = center.potPileMax ?? POT_PILE_MAX;
  const potColumns = (chips: ChipCount) => pileColumns(chips, potMax, POT_SEED);
  const betSum = state.seats.reduce((sum, s) => sum + (s ? s.currentBet : 0), 0);
  const collected = Math.max(0, state.potTotal - betSum);

  const [flights, setFlights] = useState<Flight[]>([]);
  const [winLabels, setWinLabels] = useState<WinLabel[]>([]);
  const [betHold, setBetHold] = useState<Record<number, number>>({});
  const [stackHold, setStackHold] = useState<Record<number, number>>({});
  const [potShown, setPotShown] = useState<ChipCount>(() => (collected > 0 ? book.pot : {}));
  const [potSkin, setPotSkin] = useState(book.potSkin);
  const [potPulse, setPotPulse] = useState(0);
  const seenRef = useRef(0);
  const idRef = useRef(1);
  const timers = useRef<number[]>([]);
  const potTimer = useRef<number | null>(null);
  const scope = useRef({ room: state.roomCode, hand: state.handId });
  /** Last snapshot this hook has seen, and the slides still in the air per seat (performance.now() of landing). */
  const seen = useRef<PublicTableState | null>(null);
  /** Community cards that lay on the table when the current sweep began. */
  const boardLen = useRef(state.board.length);
  const sliding = useRef(new Map<number, { amount: number; until: number }>());
  /** The pot of this hand is on its way to the winners (the amount on its plate stays until they are paid). */
  const paid = useRef(false);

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
      setStackHold({});
      setWinLabels([]);
      sliding.current.clear();
      paid.current = false;
    }
    const prevState = seen.current;
    seen.current = state;
    // The events of a new snapshot reach this effect one pass later. Until then the pot keeps its old pile, or it
    // would already show the chips that are still lying in front of the seats.
    const sweepComing = prevState !== state && diffSeatActions(prevState, state).some((d) => d.kind === 'collect');
    const boardBefore = prevState && prevState.handId === state.handId ? prevState.board.length : state.board.length;
    if (prevState !== state) boardLen.current = boardBefore;
    const under = boardLen.current > 0;
    const now = performance.now();
    const release = <T,>(set: (fn: (h: Record<number, T>) => Record<number, T>) => void, seatIndex: number) =>
      set((h) => {
        const rest = { ...h };
        delete rest[seatIndex];
        return rest;
      });
    const later = (ms: number, fn: () => void) => {
      timers.current.push(window.setTimeout(fn, ms));
    };
    const holdStack = (seatIndex: number, amount: number, landS: number) => {
      setStackHold((h) => ({ ...h, [seatIndex]: amount }));
      later(landS * 1000, () => release(setStackHold, seatIndex));
    };
    const showPot = (chips: ChipCount) => {
      setPotShown(chips);
      setPotSkin(book.potSkin);
    };
    const fresh = events.filter((e) => e.id > seenRef.current);
    if (fresh.length > 0) seenRef.current = Math.max(...fresh.map((e) => e.id));

    const next: Flight[] = [];
    const holds: Record<number, number> = {};
    let potLandS = -1;
    let returnS = -1;
    let winS = -1;
    /** Seconds from now at which the chips of all sweeps lie in the pot. */
    const sweepS = fresh.reduce((end, ev) => (ev.kind === 'collect' ? Math.max(end, ev.delay + (reduce ? REDUCED_S : MOTION.collect)) : end), 0);
    const potAfterSweep = potColumns(book.potWithReturn ?? book.pot);

    for (const ev of fresh) {
      const slot = slotOf(ev.seatIndex);
      if (!slot) continue;
      const seat = state.seats[ev.seatIndex];
      const slide = slideSeconds(ev);
      const pile = (chips: ChipCount) => pileColumns(chips, betPileMax(slot), betSeed(ev.seatIndex));

      if (slide > 0 && ev.amount > 0) {
        const liveBet = seat && seat.playerId === ev.playerId ? seat.currentBet : 0;
        const own = ownGlide?.current;
        if (own && own.seatIndex === ev.seatIndex && performance.now() - own.at < own.ms + 1500) {
          ownGlide.current = null;
          const remain = own.at + own.ms - performance.now();
          if (remain > 0 && liveBet > 0) {
            holds[ev.seatIndex] = Math.max(0, liveBet - ev.amount);
            const seatIndex = ev.seatIndex;
            later(remain, () => release(setBetHold, seatIndex));
          }
          continue;
        }
        if (reduce) continue; // reduced motion: piles simply update in place
        if (liveBet > 0) {
          holds[ev.seatIndex] = Math.max(0, liveBet - ev.amount);
          const seatIndex = ev.seatIndex;
          later((ev.delay + slide) * 1000, () => release(setBetHold, seatIndex));
        }
        sliding.current.set(ev.seatIndex, { amount: ev.amount, until: now + (ev.delay + slide) * 1000 });
        const swept = fresh.some((x) => x.kind === 'collect' && x.seatIndex === ev.seatIndex);
        const spot = swept ? book.swept[ev.seatIndex] : book.bets[ev.seatIndex];
        const end = pile(spot?.chips ?? {});
        const flying = {
          variant: 'streetBet' as const,
          skin: book.skins[ev.seatIndex],
          start: stackPile(ev.seatIndex, ev.stackBefore),
          end,
          from: slot.stackChips,
          to: slot.betChips,
          joins: (spot?.total ?? 0) > ev.amount,
        };
        const chips = pile(book.moved[ev.seatIndex] ?? {});
        if (ev.kind === 'allin') {
          chips.forEach((col, i) => {
            const wait = i * MOTION.allinColumnStagger;
            next.push({ ...flying, id: idRef.current++, columns: [col], delay: ev.delay + wait, duration: MOTION.betPush, arc: 0.5, rest: slide - MOTION.betPush - wait });
          });
        } else {
          const push = ev.kind === 'bet' || ev.kind === 'raise';
          next.push({ ...flying, id: idRef.current++, columns: chips, delay: ev.delay, duration: push ? MOTION.betPush : MOTION.callSlide, arc: push ? 0.5 : 1.1 });
        }
        continue;
      }

      if (ev.kind === 'collect') {
        const duration = reduce ? REDUCED_S : MOTION.collect;
        // A call or raise of this seat is still sliding in (this snapshot or the one before): show what was
        // already there and add the rest the moment it lands. The live pile is gone, so no hold may keep a copy.
        const slide = sliding.current.get(ev.seatIndex);
        const airborne = !reduce && slide && slide.until > now ? slide : null;
        sliding.current.delete(ev.seatIndex);
        release(setBetHold, ev.seatIndex);
        const lying = (amount: number) => pile(chipsAt(book, book.swept[ev.seatIndex], amount));
        next.push({
          id: idRef.current++,
          variant: 'streetBet',
          columns: lying(ev.amount),
          skin: book.skins[ev.seatIndex],
          preColumns: airborne ? lying(ev.amount - airborne.amount) : undefined,
          preFor: airborne ? (airborne.until - now) / 1000 : 0,
          end: potAfterSweep,
          rest: sweepS - ev.delay - duration,
          from: slot.betChips,
          to: center.potChips,
          delay: ev.delay,
          duration,
          arc: 0,
          under,
          joins: true,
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
          variant: 'centerPot',
          columns: potColumns(book.returned[ev.seatIndex] ?? {}),
          skin: book.skins[ev.seatIndex],
          start: potAfterSweep,
          end: stackPile(ev.seatIndex, ev.stackBefore + ev.amount),
          winner: { handId: ev.handId, roomCode: ev.roomCode, playerId: ev.playerId, seatIndex: ev.seatIndex },
          from: center.potChips,
          to: slot.stackChips,
          delay: ev.delay,
          duration,
          arc: reduce ? 0 : 1.1,
          hiddenBeforeStart: true,
          under: state.board.length > 0,
          joins: true,
        });
        returnS = ev.delay;
        holdStack(ev.seatIndex, ev.stackBefore, ev.delay + duration);
        continue;
      }

      if (ev.kind === 'win') {
        if (ev.handId !== state.handId || ev.roomCode !== state.roomCode || seat?.playerId !== ev.playerId) continue;
        const winner = { handId: ev.handId, roomCode: ev.roomCode, playerId: ev.playerId, seatIndex: ev.seatIndex };
        const duration = reduce ? REDUCED_S : MOTION.toWinner;
        winS = Math.max(winS, ev.delay);
        next.push({
          id: idRef.current++,
          variant: 'centerPot',
          columns: potColumns(book.won[ev.playerId] ?? {}),
          skin: book.potSkin,
          start: potColumns(book.pot),
          end: stackPile(ev.seatIndex, ev.stackBefore + ev.amount),
          winner,
          from: center.potChips,
          to: slot.stackChips,
          delay: ev.delay,
          duration,
          arc: reduce ? 0 : 1.4,
          hiddenBeforeStart: true,
          under: state.board.length > 0,
          joins: true,
        });
        holdStack(ev.seatIndex, ev.stackBefore, ev.delay + duration);
        // Lands together with the potWin cascade (played at 60% of the glide in useSeatActionEvents).
        const showAt = (ev.delay + duration * 0.6) * 1000;
        const { amount, net } = ev;
        if (net === undefined || net <= 0) continue;
        // It stays until the next hand begins.
        const labelId = idRef.current++;
        later(showAt, () => setWinLabels((l) => [...l, { id: labelId, ...winner, amount, net }]));
      }
    }

    if (next.length > 0) setFlights((f) => [...f, ...next]);
    if (Object.keys(holds).length > 0) setBetHold((h) => ({ ...h, ...holds }));

    // Centre pot: wait for the sweep, then show the new pile and light the plate once. Uncalled chips lie in it until
    // they lift off, and the whole pile is gone in the moment it starts to move to the winner.
    if (potLandS >= 0) {
      if (potTimer.current !== null) window.clearTimeout(potTimer.current);
      potTimer.current = window.setTimeout(() => {
        potTimer.current = null;
        showPot(book.potWithReturn ?? book.pot);
        setPotPulse((n) => n + 1);
      }, potLandS * 1000);
    } else if (potTimer.current === null && !sweepComing && !paid.current) {
      showPot(returnS >= 0 ? book.potWithReturn ?? book.pot : winS >= 0 || collected > 0 ? book.pot : {});
    }
    if (returnS >= 0) later(Math.max(potLandS, returnS) * 1000 + 1, () => showPot(book.pot));
    if (winS >= 0) {
      paid.current = true;
      later(Math.max(potLandS, winS) * 1000 + 1, () => showPot({}));
    }
  }, [events, collected, state]);

  const removeFlight = useCallback((id: number) => setFlights((f) => f.filter((x) => x.id !== id)), []);
  const current = (w: NonNullable<Flight['winner']>) => w.roomCode === state.roomCode &&
    w.handId === state.handId && state.seats[w.seatIndex]?.playerId === w.playerId;
  return { flights: flights.filter(f => !f.winner || current(f.winner)),
    winLabels: winLabels.filter(current), betHold, stackHold, potPulse, removeFlight,
    betChips: (seatIndex, amount) => chipsAt(book, book.bets[seatIndex], amount), potPile: potColumns(potShown), potSkin };
}

/** One chip pile gliding between two stage anchors (transform + opacity only). With reduced motion it fades in where it goes. */
function FlightPile({ f, onDone, stageH }: { f: Flight; onDone: (id: number) => void; stageH: number }) {
  const reduce = useReducedMotion();
  const p = useMotionValue(0);
  const [started, setStarted] = useState(f.delay <= 0);
  const [whole, setWhole] = useState((f.preFor ?? f.delay) <= 0);
  const [landed, setLanded] = useState(false);
  const dx = f.to.x - f.from.x;
  const dy = (f.to.y - f.from.y) * (stageH / 100);
  const x = useTransform(p, (v) => `${dx * v}cqw`);
  const y = useTransform(p, (v) => `${dy * v - 4 * f.arc * v * (1 - v)}cqw`);
  /** 1 -> 0 once the resting pile has taken over. */
  const opacity = useMotionValue(1);

  /** A flight is flown once, with the data it started with. */
  const fly = useEffectEvent(() => {
    const timers: number[] = [];
    if (f.delay > 0) timers.push(window.setTimeout(() => setStarted(true), f.delay * 1000));
    if ((f.preFor ?? 0) > 0) timers.push(window.setTimeout(() => setWhole(true), f.preFor! * 1000));
    const running: { stop: () => void }[] = [];
    const onComplete = () => {
      // The pile below takes over; this one fades on top of it, so nothing blinks in between.
      setLanded(true);
      running.push(animate(opacity, 0, { duration: HANDOVER_S, delay: Math.max(0, f.rest ?? 0), ease: 'linear', onComplete: () => onDone(f.id) }));
    };
    if (reduce) {
      timers.push(window.setTimeout(() => {
        p.set(1);
        opacity.set(0);
        running.push(animate(opacity, 1, { duration: f.duration, ease: 'linear', onComplete }));
      }, f.delay * 1000));
    } else {
      running.push(animate(p, 1, { duration: f.duration, delay: f.delay, ease: EASE_CHIP, onComplete }));
    }
    return () => {
      for (const t of timers) window.clearTimeout(t);
      for (const c of running) c.stop();
    };
  });
  useEffect(() => fly(), []);

  if (!started && f.hiddenBeforeStart) return null;
  const columns = started || whole ? f.columns : f.preColumns ?? f.columns;
  return (
    <motion.div className={`kyoto-flight${f.under ? ' is-under' : ''}${landed ? ' is-landed' : ''}`} style={{ left: `${f.from.x}%`, top: `${f.from.y}%`, x, y, opacity }}>
      <GlidingChips variant={f.variant} columns={columns} skin={f.skin} p={p} start={f.start} end={f.end} joins={f.joins} />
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
