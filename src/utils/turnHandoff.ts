/**
 * Soft hand-over of the turn marker (timer ring + glow) between two seats. Pure rules, shared by the desktop
 * stool ring (TurnTimerRing) and the phone tile ring (TileTimerRing); tests/turnHandoff.test.ts.
 *
 * The ring layer stays mounted on every occupied seat. Its state only picks a CSS animation:
 * - `never`: this seat has not been on the clock since it mounted (invisible, nothing animates)
 * - `on`:    on the clock: fades in over 220ms (opacity 0 -> 1, scale 0.96 -> 1)
 * - `off`:   the turn moved on: fades out over 200ms (opacity 1 -> 0, scale 1.02 -> 1) while the ring keeps
 *            ("freezes") its last progress and colour, so it never jumps back to 100 % before it is gone.
 */
export type TurnRingState = 'never' | 'on' | 'off';

export const TURN_FADE_IN_MS = 220;
export const TURN_FADE_OUT_MS = 200;
export const TURN_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';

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
