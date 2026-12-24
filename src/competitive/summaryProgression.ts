/**
 * Timeline of the session summary ("Session-Abrechnung"): four phases that turn a settlement into a small reward
 * moment. Pure function of the elapsed time, so the order of the reveal is testable without a browser.
 *
 *   1.    0 –   260 ms  the sheet rests on the previous RP total and the previous progress line
 *   2.  260 – 1.050 ms  the RP change counts up (+0 -> +46), with a quiet chip tick and a light pulse behind the emblem
 *   3.  520 – 1.520 ms  the progress line grows from the old to the new total; a promotion fills the line, switches the
 *                       emblem and restarts at 0 in the new league
 *   4. from 1.540 ms    only now "Noch X RP bis <next league>" slides in
 */
import { fmtSigned } from '../../shared/utils/format';
import { getRankForRp, rankProgress, type SeasonRank } from '../../shared/competitive/tiers';

export const SUMMARY_COUNT_START_MS = 260;
export const SUMMARY_COUNT_END_MS = 1_050;
export const SUMMARY_BAR_START_MS = 520;
export const SUMMARY_BAR_END_MS = 1_520;
export const SUMMARY_REVEAL_MS = 1_540;

export type SummaryPhase = 'rest' | 'count' | 'bar' | 'reveal';

export interface SummaryFrame {
  phase: SummaryPhase;
  /** RP change shown in the big number (0 at the start, the effective change at the end). */
  shownDelta: number;
  /** RP total the progress line currently stands on. */
  barRp: number;
  /** League of `barRp`: switches the moment the line crosses a league border. */
  rank: SeasonRank;
  nextRank: SeasonRank | null;
  /** 0..1 fill of the progress line inside `rank`. */
  fraction: number;
  /** The count-up is running (chip ticks, light pulse). */
  counting: boolean;
  /** The line has stopped and the "Noch X RP bis ..." line may slide in. */
  revealNext: boolean;
  done: boolean;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** Calm ease-out without overshoot. */
const easeOut = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);

/** `position`: the place on the season board after the session (null = unknown); it decides between Diamant and Meister. */
export function summaryFrameAt(elapsedMs: number, rpBefore: number, rpAfter: number, position: number | null = null): SummaryFrame {
  const t = Math.max(0, elapsedMs);
  const effective = rpAfter - rpBefore;
  const countT = clamp01((t - SUMMARY_COUNT_START_MS) / (SUMMARY_COUNT_END_MS - SUMMARY_COUNT_START_MS));
  const barT = clamp01((t - SUMMARY_BAR_START_MS) / (SUMMARY_BAR_END_MS - SUMMARY_BAR_START_MS));
  const revealNext = t >= SUMMARY_REVEAL_MS;

  const shownDelta = countT >= 1 ? effective : Math.trunc(effective * easeOut(countT));
  const barRp = barT >= 1 ? rpAfter : rpBefore + (rpAfter - rpBefore) * easeOut(barT);
  const progress = rankProgress(barRp);

  let phase: SummaryPhase = 'rest';
  if (revealNext) phase = 'reveal';
  else if (t >= SUMMARY_COUNT_END_MS) phase = 'bar';
  else if (t >= SUMMARY_COUNT_START_MS) phase = 'count';

  return {
    phase,
    shownDelta,
    barRp,
    rank: getRankForRp(barRp, position),
    nextRank: progress.next,
    fraction: progress.fraction,
    counting: effective !== 0 && t >= SUMMARY_COUNT_START_MS && countT < 1,
    revealNext,
    done: revealNext,
  };
}

/** Frame after the whole sequence (click to skip, reduced motion). */
export function summaryFinalFrame(rpBefore: number, rpAfter: number, position: number | null = null): SummaryFrame {
  return summaryFrameAt(SUMMARY_REVEAL_MS, rpBefore, rpAfter, position);
}

/** "+14 RP", "−15 RP", "0 RP": no sign for a change that did not happen. */
export function summaryRpText(n: number): string {
  if (n === 0) return '0 RP';
  return `${fmtSigned(n)} RP`;
}

/** Big number during the count-up: a gain starts at "+0 RP" and a loss at "−0 RP", so the sign never jumps in. */
export function summaryCountText(shownDelta: number, effective: number): string {
  if (shownDelta === 0 && effective !== 0) return `${effective > 0 ? '+' : '−'}0 RP`;
  return summaryRpText(shownDelta);
}

/**
 * The same count as `summaryCountText`, without the unit: "+0", "+46", "−15", "0". The sheet sets the number in the
 * mono face and the "RP" beside it as its own smaller word, so the two never share one monospace string.
 */
export function summaryCountNumber(shownDelta: number, effective: number): string {
  const text = summaryCountText(shownDelta, effective);
  return text.slice(0, text.length - ' RP'.length);
}

/** 0..1 progress of the count-up (phase 2): drives the rising pitch of the chip ticks. */
export function summaryCountProgress(elapsedMs: number): number {
  return clamp01((elapsedMs - SUMMARY_COUNT_START_MS) / (SUMMARY_COUNT_END_MS - SUMMARY_COUNT_START_MS));
}
