import type { PlayerActionType } from '../../shared/types/protocol';
import type { ActionOptions } from '../components/common/game';
import type { DraggedBetActionType, DraggedBetResolution } from './betRounding';

/**
 * Pure rules of the hero's action session (useBetDraft): the one place that decides what the Bet / Raise button
 * shows and sends, shared by the portrait dock, the landscape column and the desktop console. Kept free of React
 * so tests/actionSession.test.ts can check it.
 */

export type PreAction = 'checkfold' | 'autocheck' | null;

/** A fresh button ignores taps for this long (own turn began, layout changed, raise drawer just opened). */
export const TAP_GUARD_MS = 320;

export interface RaiseButtonView {
  word: 'Bet' | 'Raise' | 'All-In';
  /** Street total the button would send (what the amount line shows). */
  total: number;
  action: PlayerActionType;
  /** The staged chips are not a legal raise yet: the button names the minimum instead of sending. */
  short: boolean;
}

/** Bet / Raise button for a draft of `draft` added chips (0 = nothing staged: the minimum raise). */
export function raiseButtonView(p: {
  opts: ActionOptions;
  draft: number;
  total: number;
  resolution: DraggedBetResolution | null;
}): RaiseButtonView {
  const { opts, draft, resolution } = p;
  const base: 'Bet' | 'Raise' = opts.aggressiveKind === 'bet' ? 'Bet' : 'Raise';
  if (draft > 0 && resolution) {
    if (resolution.status === 'valid' && resolution.actionType === 'allin') return { word: 'All-In', total: opts.maxTo, action: 'allin', short: false };
    if (resolution.status === 'valid' && resolution.actionType !== 'call') return { word: base, total: resolution.targetTotal, action: opts.aggressiveKind, short: false };
    return { word: base, total: opts.minTo, action: opts.aggressiveKind, short: true };
  }
  if (opts.minTo >= opts.maxTo) return { word: 'All-In', total: opts.maxTo, action: 'allin', short: false };
  return { word: base, total: opts.minTo, action: opts.aggressiveKind, short: false };
}

/**
 * The limits moved while a draft was open. Returns the sentence that explains the new limit when the drafted
 * street total `total` is no longer legal, otherwise null (the draft stays untouched).
 */
export function boundsNotice(total: number, opts: ActionOptions, fmt: (n: number) => string): string | null {
  const maxTo = Math.max(opts.minTo, opts.maxTo);
  if (total > maxTo) return `Mehr als ${fmt(maxTo)} geht jetzt nicht. Bitte noch einmal bestätigen.`;
  if (total < opts.minTo) return `Es müssen jetzt mindestens ${fmt(opts.minTo)} sein. Bitte noch einmal bestätigen.`;
  return null;
}

/** Too few chips for what they were meant to be: from which amount it works. */
export function tooFewNotice(kind: DraggedBetActionType, min: string): string {
  const from = { call: `Ein Call kostet ${min}`, bet: `Eine Bet geht ab ${min}`, raise: `Ein Raise geht ab ${min}`, allin: `Ein All-In sind ${min}` }[kind];
  return `${from}. Zieh noch Chips dazu.`;
}

/** Layout family of the table screen. A change between two of them is a "layout change" (rotation / resize). */
export type TableLayoutMode = 'portrait' | 'landscape' | 'column' | 'desktop';
