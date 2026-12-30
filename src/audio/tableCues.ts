import type { PublicTableState } from '../../shared/types/protocol';
import { BOARD_STAGGER_S, BOARD_TURN_AT_S, dealLeadS } from '../config/cardMotion';
import { boardLeadS } from '../hooks/useSeatActionEvents';
import type { Feel } from '../utils/feel';
import type { PokerSoundName } from './soundEngine';

export interface TableCue {
  name: PokerSoundName;
  /** ms after the snapshot arrived. */
  at: number;
  gain?: number;
  /** What the player feels at that moment. */
  feel?: Feel;
}

/** Deal rhythm: one card impulse every 65 ms, never more than 5 (a 9-max deal must not rattle). */
export const DEAL_STEP_MS = 65;
export const DEAL_MAX_IMPULSES = 5;
/** The puck settles first, the cards follow. */
const DEAL_LEAD_MS = 90;
/** The board cards turn one after the other (config/cardMotion.ts); each flip is heard as its card turns. */
export const FLIP_STEP_MS = Math.round(BOARD_STAGGER_S * 1000);
export const FLIP_LEAD_MS = Math.round(BOARD_TURN_AT_S * 1000);
/** Several seats tabling cards at the showdown: a small stagger so the flips stay distinct. */
const SHOW_STEP_MS = 80;
const SHOW_MAX = 4;

/**
 * Sounds for table-level changes between two snapshots: the new deal, board cards and tabled hole cards.
 * Seat actions and the pot win are voiced by useSeatActionEvents; rabbit-hunt cards by BoardSlots.
 */
export function tableStateCues(prev: PublicTableState, next: PublicTableState, mySeatIndex: number | null): TableCue[] {
  // Three-card rule: the button moves before the cards do, and its owner is called.
  if (next.dealChoice && next.dealChoice.playerId !== prev.dealChoice?.playerId) {
    const cues: TableCue[] = next.dealerSeatIndex !== prev.dealerSeatIndex ? [{ name: 'dealerMove', at: 0 }] : [];
    if (next.dealChoice.seatIndex === mySeatIndex) cues.push({ name: 'turnChime', at: 0, feel: 'turn' });
    return cues;
  }
  if (next.handId !== prev.handId && next.street !== 'waiting') {
    const dealt = next.seats.filter((s) => !!s && s.status !== 'sitting_out' && s.status !== 'away').length;
    const impulses = Math.max(1, Math.min(DEAL_MAX_IMPULSES, dealt));
    const cues: TableCue[] = [];
    if (next.dealerSeatIndex !== prev.dealerSeatIndex) cues.push({ name: 'dealerMove', at: 0 });
    const lead = Math.max(cues.length > 0 ? DEAL_LEAD_MS : 0, Math.round(dealLeadS(prev, next) * 1000));
    // Whoever is first to act feels the own turn instead. With cards on the board the hand was dealt a while ago.
    const opens = next.activeSeatIndex === mySeatIndex && !next.isPaused;
    const felt = mySeatIndex !== null && !!next.seats[mySeatIndex]?.hasCards && !opens && next.board.length === 0;
    for (let i = 0; i < impulses; i++) cues.push({ name: 'cardDeal', at: lead + i * DEAL_STEP_MS, ...(felt && i === 0 ? { feel: 'deal' as const } : {}) });
    return cues;
  }

  if (next.twiceOffer && !prev.twiceOffer && mySeatIndex !== null && next.twiceOffer.waiting.includes(next.seats[mySeatIndex]?.playerId ?? '')) return [{ name: 'turnChime', at: 0, feel: 'turn' }];

  const added = next.board.length - prev.board.length;
  if (added > 0) {
    // The street bets are swept into the pot first (BoardSlots waits the same time), then the cards glide in and turn.
    const lead = Math.round(boardLeadS(prev, next) * 1000) + FLIP_LEAD_MS;
    const felt = runoutFeel(prev, next, mySeatIndex);
    return Array.from({ length: added }, (_, i) => ({ name: 'cardFlip' as const, at: lead + i * FLIP_STEP_MS, ...(felt && i === added - 1 ? { feel: felt } : {}) }));
  }

  // Seats that tabled cards (Show One / Show Both / showdown): the hero's own forward toss, opponents' flips.
  const cues: TableCue[] = [];
  let n = 0;
  next.seats.forEach((seat, i) => {
    const before = prev.seats[i];
    const prevSeq = before && seat && before.playerId === seat.playerId ? before.revealSeq ?? 0 : 0;
    if (!seat || (seat.revealSeq ?? 0) <= prevSeq || n >= SHOW_MAX) return;
    cues.push({ name: i === mySeatIndex ? 'cardToss' : 'cardFlip', at: n * SHOW_STEP_MS });
    n++;
  });
  return cues;
}

/**
 * The board runs out after an all-in and the player still has a hand in it: every street is felt with its last card.
 * More than one street at once is a table that catches up, for whoever was away.
 */
function runoutFeel(prev: PublicTableState, next: PublicTableState, mySeatIndex: number | null): Feel | null {
  const me = mySeatIndex === null ? null : prev.seats[mySeatIndex];
  if (!me?.hasCards || me.status === 'folded' || prev.activeSeatIndex !== null || next.activeSeatIndex !== null) return null;
  if (next.board.length - prev.board.length !== (prev.board.length === 0 ? 3 : 1)) return null;
  return next.board.length === 5 ? 'done' : 'place';
}

/** What happens to the player without a sound of its own: "Noch da?" and chips that were bought in again. */
export function tableStateFeel(prev: PublicTableState, next: PublicTableState, mySeatIndex: number | null): Feel | null {
  const me = mySeatIndex === null ? null : next.seats[mySeatIndex];
  const before = mySeatIndex === null ? null : prev.seats[mySeatIndex];
  if (!me || before?.playerId !== me.playerId) return null;
  if (me.competitive?.isAfk && !before.competitive?.isAfk) return 'turn';
  const rebuys = (s: PublicTableState) => s.ledger.find((l) => l.playerId === me.playerId)?.rebuyCount ?? 0;
  return rebuys(next) > rebuys(prev) ? 'done' : null;
}

/** Seconds of the hero's clock that tick audibly (5, 4, 3, 2, 1). */
const TIMER_TICK_FROM_S = 5;

/** The whole second the clock shows (1..5) when it should tick, else null. */
export function timerTickSecond(deadlineTs: number | null, now: number): number | null {
  if (deadlineTs === null) return null;
  const left = Math.ceil((deadlineTs - now) / 1000);
  return left >= 1 && left <= TIMER_TICK_FROM_S ? left : null;
}

/** So much of the own clock is left when it calls the player back: time enough to look and to decide. */
const TIMER_CALL_MS = 10_000;

/** How much of a turn of `turnSec` is left when its clock calls: ten seconds, in a shorter turn half of it. */
export function timerCallMs(turnSec: number): number {
  return Math.min(TIMER_CALL_MS, turnSec * 500);
}

/** From this second on the hand is warned once more. */
const TIMER_FELT_FROM_S = 3;

/** What the own clock has said in this turn. */
export interface ClockSaid {
  called: boolean;
  warned: boolean;
  /** The last second that ticked. */
  second: number | null;
}
export const CLOCK_SILENT: ClockSaid = { called: false, warned: false, second: null };

/**
 * What the hero's clock says at `now` and what it has said after that. While there is still time to decide it calls the
 * player back, once: the chime of the turn again and a warning in the hand. Every whole second of the last five ticks
 * quietly, and with three left the hand is warned once more. Call and warning come again only for a clock with more
 * time on it; seconds that tick already need no call, and a clock that has run out says nothing.
 */
export function clockSays(said: ClockSaid, deadlineTs: number, turnSec: number, now: number): { said: ClockSaid; sound: PokerSoundName | null; feel: Feel | null } {
  const left = deadlineTs - now;
  const sec = timerTickSecond(deadlineTs, now);
  const next: ClockSaid = { called: left <= timerCallMs(turnSec), warned: sec !== null && sec <= TIMER_FELT_FROM_S, second: sec ?? said.second };
  if (next.called && !said.called && sec === null && left > 0) return { said: next, sound: 'turnChime', feel: 'late' };
  return { said: next, sound: sec !== null && sec !== said.second ? 'timerTick' : null, feel: next.warned && !said.warned ? 'hurry' : null };
}
