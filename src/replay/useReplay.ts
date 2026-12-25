import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReplayFrame } from '../../shared/replay/handReplay';
import type { PublicTableState } from '../../shared/types/protocol';

type Mark = ReplayFrame['mark'];

export interface ReplayPlayer {
  state: PublicTableState;
  /** Which frame it shows. */
  index: number;
  mark: Mark;
  /** Where the hand can be entered, in its order. */
  marks: Mark[];
  playing: boolean;
  over: boolean;
  /** It stands at the frame it was told to wait at. */
  waits: boolean;
  /** Pauses, goes on, or starts again after the end. */
  toggle: () => void;
  jump: (to: Mark) => void;
}

/**
 * Plays a hand frame by frame. Each start and each step back counts as a hand of its own, so the cards are dealt again.
 * `waitAt`: it stops at this frame for as long as the number is given.
 */
export function useReplay(frames: readonly ReplayFrame[], waitAt: number | null = null): ReplayPlayer {
  const [{ index, take }, setPlace] = useState({ index: 0, take: 1 });
  const [playing, setPlaying] = useState(true);
  const frame = frames[index];
  const over = index === frames.length - 1;
  const waits = index === waitAt;

  useEffect(() => {
    if (!playing || over || waits) return;
    const timer = window.setTimeout(() => setPlace((p) => ({ ...p, index: p.index + 1 })), frame.holdMs);
    return () => window.clearTimeout(timer);
  }, [playing, over, waits, frame]);

  const go = useCallback((to: number) => {
    setPlace((p) => ({ index: to, take: to > p.index ? p.take : p.take + 1 }));
    setPlaying(true);
  }, []);
  const state = useMemo(() => asTake(frame.state, take), [frame, take]);
  const marks = useMemo(() => [...new Set(frames.map((f) => f.mark))], [frames]);
  return {
    state, index, marks, mark: frame.mark, playing: playing && !over, over, waits,
    toggle: () => (over ? go(0) : setPlaying((p) => !p)),
    jump: (to) => go(frames.findIndex((f) => f.mark === to)),
  };
}

function asTake(state: PublicTableState, take: number): PublicTableState {
  const handId = `${state.handId}-${take}`;
  return {
    ...state, handId,
    lastHandLog: state.lastHandLog && { ...state.lastHandLog, handId },
    uncalledReturn: state.uncalledReturn && { ...state.uncalledReturn, handId },
  };
}
