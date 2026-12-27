/**
 * Soft hand-over of the clock between two seats. Pure rules for TurnTimerRing (desktop and phone table);
 * tests/turnHandoff.test.ts.
 *
 * The clock stays mounted on every occupied seat. Its state only picks a CSS animation (seats.css):
 * - `never`: this seat has not been on the clock since it mounted (invisible, nothing animates)
 * - `on`:    on the clock: comes in 220ms (`--dur-enter`)
 * - `off`:   the turn moved on: leaves in 140ms (`--dur-leave`) and keeps its last progress and colour, so it never
 *            jumps back to 100 % before it is gone.
 */
export type TurnRingState = 'never' | 'on' | 'off';

export function nextTurnRingState(prev: TurnRingState, active: boolean): TurnRingState {
  if (active) return 'on';
  return prev === 'never' ? 'never' : 'off';
}

/** Progress (0..1) of the turn clock; a seat without a clock shows the full ring. */
export function turnProgress(deadlineTs: number | null, timerSec: number, now: number): number {
  if (deadlineTs === null || timerSec <= 0) return 1;
  return Math.min(1, Math.max(0, (deadlineTs - now) / (timerSec * 1000)));
}

/**
 * What the ring paints: live progress while the seat is on the clock, the last painted value while it fades out
 * (frozen), and the full ring when it has never been painted.
 */
export function paintedProgress(active: boolean, live: number, lastPainted: number | null): number {
  if (active) return live;
  return lastPainted ?? 1;
}
