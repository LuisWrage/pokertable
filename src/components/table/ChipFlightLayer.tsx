import { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import type { PublicTableState } from '../../types/protocol';
import ChipStack from './ChipStack';
import type { CenterLayout, Pt, SlotLayout } from './layout';

export interface Flight {
  id: number;
  amount: number;
  kind: 'toPot' | 'toWinner';
  from: Pt;
  to: Pt;
  delay: number;
}

export interface WinLabel {
  id: number;
  seatIndex: number;
  amount: number;
}

interface Snapshot {
  handId: string;
  street: string;
  bets: Array<{ seatIndex: number; amount: number }>;
}

const TO_POT_S = 0.52;
const TO_WINNER_S = 0.76;
const STAGGER_S = 0.04;
const WIN_LABEL_MS = 1800;
/** Time a rising centre pot waits for its bet chips to arrive. */
export const POT_HOLD_MS = 700;

function snapshot(state: PublicTableState): Snapshot {
  const bets: Snapshot['bets'] = [];
  for (const s of state.seats) if (s && s.currentBet > 0) bets.push({ seatIndex: s.seatIndex, amount: s.currentBet });
  return { handId: state.handId, street: state.street, bets };
}

interface Result {
  flights: Flight[];
  winLabels: WinLabel[];
  removeFlight: (id: number) => void;
}

/**
 * Watches state transitions and emits chip flights:
 * - street end: every previous bet pile flies to the centre pot
 * - hand end: pot chips fly to the winners' stacks, then a "+N" label shows
 */
export function useChipFlights(
  state: PublicTableState,
  slotOf: (seatIndex: number) => SlotLayout | undefined,
  center: CenterLayout,
): Result {
  const reduce = useReducedMotion();
  const [flights, setFlights] = useState<Flight[]>([]);
  const [winLabels, setWinLabels] = useState<WinLabel[]>([]);
  const prevRef = useRef<Snapshot | null>(null);
  const logIdRef = useRef<string | null>(state.lastHandLog?.handId ?? null);
  const idRef = useRef(1);
  const timers = useRef<number[]>([]);

  useEffect(
    () => () => {
      for (const t of timers.current) window.clearTimeout(t);
      timers.current = [];
    },
    [],
  );

  useEffect(() => {
    const prev = prevRef.current;
    const now = snapshot(state);
    prevRef.current = now;
    const toPotS = reduce ? 0.12 : TO_POT_S;
    const toWinnerS = reduce ? 0.12 : TO_WINNER_S;
    const stagger = reduce ? 0 : STAGGER_S;
    const next: Flight[] = [];
    let winnerDelay = 0.1;

    if (prev && prev.handId === now.handId && prev.bets.length > 0) {
      const streetChanged = prev.street !== now.street;
      const cleared = now.bets.length === 0;
      if (streetChanged || cleared) {
        prev.bets.forEach((b, i) => {
          const slot = slotOf(b.seatIndex);
          if (!slot) return;
          next.push({ id: idRef.current++, amount: b.amount, kind: 'toPot', from: slot.betChips, to: center.potChips, delay: i * stagger });
        });
        if (next.length > 0) winnerDelay = toPotS + next.length * stagger + 0.08;
      }
    }

    const logId = state.lastHandLog?.handId ?? null;
    if (logId !== null && logId !== logIdRef.current) {
      const log = state.lastHandLog;
      if (log) {
        for (const w of log.winners) {
          const seat = state.seats.find((s) => s !== null && s.playerId === w.playerId) ?? null;
          const slot = seat ? slotOf(seat.seatIndex) : undefined;
          if (!seat || !slot || w.amount <= 0) continue;
          next.push({ id: idRef.current++, amount: w.amount, kind: 'toWinner', from: center.potChips, to: slot.stackChips, delay: winnerDelay });
          const labelId = idRef.current++;
          const showAt = (winnerDelay + toWinnerS) * 1000;
          const seatIndex = seat.seatIndex;
          const amount = w.amount;
          timers.current.push(
            window.setTimeout(() => setWinLabels((l) => [...l, { id: labelId, seatIndex, amount }]), showAt),
            window.setTimeout(() => setWinLabels((l) => l.filter((x) => x.id !== labelId)), showAt + WIN_LABEL_MS),
          );
        }
      }
    }
    logIdRef.current = logId;

    if (next.length > 0) setFlights((f) => [...f, ...next]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const removeFlight = useCallback((id: number) => setFlights((f) => f.filter((x) => x.id !== id)), []);
  return { flights, winLabels, removeFlight };
}

interface LayerProps {
  flights: Flight[];
  onDone: (id: number) => void;
}

/** Animates chip piles between stage anchors (left/top in stage %), so no DOM measuring is needed. */
export default function ChipFlightLayer({ flights, onDone }: LayerProps) {
  const reduce = useReducedMotion();
  return (
    <>
      {flights.map((f) => {
        const toPot = f.kind === 'toPot';
        const duration = reduce ? 0.12 : toPot ? TO_POT_S : TO_WINNER_S;
        const ease = toPot ? ([0.22, 1, 0.36, 1] as const) : ([0.65, 0, 0.35, 1] as const);
        const midY = (f.from.y + f.to.y) / 2 - (toPot || reduce ? 0 : 2.6);
        return (
          <motion.div
            key={f.id}
            className="kyoto-flight"
            initial={{ left: `${f.from.x}%`, top: `${f.from.y}%`, opacity: 1 }}
            animate={{
              left: `${f.to.x}%`,
              top: toPot || reduce ? `${f.to.y}%` : [`${f.from.y}%`, `${midY}%`, `${f.to.y}%`],
              opacity: [1, 1, 0],
            }}
            transition={{
              left: { duration, ease, delay: f.delay },
              top: { duration, ease, delay: f.delay },
              opacity: { duration: duration + 0.1, times: [0, 0.85, 1], delay: f.delay },
            }}
            onAnimationComplete={() => onDone(f.id)}
          >
            <ChipStack amount={f.amount} variant={toPot ? 'streetBet' : 'centerPot'} />
          </motion.div>
        );
      })}
    </>
  );
}
