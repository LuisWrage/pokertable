/** The last seconds of a turn: the whole track of the clock and the number are red. */
export const URGENT_SECS = 5;

/** Whole seconds left on the clock, as the seat shows them. */
export const secondsLeft = (deadlineTs: number, now: number): number => Math.max(0, Math.ceil((deadlineTs - now) / 1000));

/** Are track and number red? A seat without a clock never is. */
export const isUrgent = (deadlineTs: number | null, now: number): boolean => deadlineTs !== null && secondsLeft(deadlineTs, now) <= URGENT_SECS;
