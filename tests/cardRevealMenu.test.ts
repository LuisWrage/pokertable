import { describe, expect, it } from 'vitest';
import {
  cardRevealMenuInput,
  revealTablePhase,
  shouldShowCardRevealMenu,
  type CardRevealMenuInput,
} from '../src/utils/cardRevealMenu';
import type { PublicSeatState, PublicTableState } from '../shared/types/protocol';
import { isShowWindowOpen } from '../party/table/reveal';

/** Post-hand window of hand-7: the hero won without showdown and has shown nothing yet. */
function postHand(over: Partial<CardRevealMenuInput> = {}): CardRevealMenuInput {
  return {
    phase: 'post-hand',
    handId: 'hand-7',
    endedHandId: 'hand-7',
    lastHandSummaryHandId: 'hand-7',
    heroWonWithoutShowdown: true,
    heroSeated: true,
    heroHoleCards: ['QC', 'JC'],
    shownCardIndices: [],
    closedHandId: null,
    ...over,
  };
}

describe('shouldShowCardRevealMenu', () => {
  it('is true in the post-hand window while at least one hero card is still unshown', () => {
    expect(shouldShowCardRevealMenu(postHand())).toBe(true);
    expect(shouldShowCardRevealMenu(postHand({ shownCardIndices: [0] }))).toBe(true);
    expect(shouldShowCardRevealMenu(postHand({ shownCardIndices: [1] }))).toBe(true);
  });

  it('is false at once when the phase is a live street or waiting, even with the last-hand summary still set', () => {
    for (const phase of ['preflop', 'flop', 'turn', 'river', 'waiting', 'showdown'] as const) {
      // lastHandSummaryHandId and endedHandId still point at the ended hand: never enough on their own.
      expect(shouldShowCardRevealMenu(postHand({ phase }))).toBe(false);
    }
  });

  it('is false as soon as the handId moves on to a new hand', () => {
    expect(shouldShowCardRevealMenu(postHand({ handId: 'hand-8' }))).toBe(false);
    expect(shouldShowCardRevealMenu(postHand({ handId: 'hand-8', endedHandId: null }))).toBe(false);
    expect(shouldShowCardRevealMenu(postHand({ endedHandId: null }))).toBe(false);
  });

  it('is false once both cards are shown or the hero closed the menu with "Beide zeigen"', () => {
    expect(shouldShowCardRevealMenu(postHand({ shownCardIndices: [0, 1] }))).toBe(false);
    expect(shouldShowCardRevealMenu(postHand({ closedHandId: 'hand-7' }))).toBe(false);
    // A close from an older hand does not block this hand's menu.
    expect(shouldShowCardRevealMenu(postHand({ closedHandId: 'hand-6' }))).toBe(true);
  });

  it('is false when the hero left the seat, did not win without showdown, or the summary is from another hand', () => {
    expect(shouldShowCardRevealMenu(postHand({ heroSeated: false }))).toBe(false);
    expect(shouldShowCardRevealMenu(postHand({ heroWonWithoutShowdown: false }))).toBe(false);
    expect(shouldShowCardRevealMenu(postHand({ lastHandSummaryHandId: 'hand-6' }))).toBe(false);
    expect(shouldShowCardRevealMenu(postHand({ heroHoleCards: null }))).toBe(false);
  });
});

describe('cardRevealMenuInput / revealTablePhase from a state snapshot', () => {
  const HERO = 'p-hero';
  const seat = (over: Partial<PublicSeatState> = {}): PublicSeatState => ({
    seatIndex: 1,
    playerId: HERO,
    name: 'Ben',
    stack: 2030,
    currentBet: 0,
    totalCommitted: 0,
    status: 'active',
    isHost: false,
    isConnected: true,
    hasCards: true,
    holeCards: ['QC', 'JC'],
    ...over,
  });
  const state = (over: Partial<PublicTableState>): PublicTableState =>
    ({
      handId: 'hand-7',
      street: 'flop',
      showWindowHandId: 'hand-7',
      lastHandLog: { handId: 'hand-7', winners: [{ playerId: HERO, name: 'Ben', amount: 30 }] },
      ...over,
    }) as PublicTableState;

  it('a fold-win on the flop is the post-hand phase while the server window is open', () => {
    const s = state({});
    expect(revealTablePhase(s)).toBe('post-hand');
    expect(shouldShowCardRevealMenu(cardRevealMenuInput(s, seat(), HERO, null))).toBe(true);
  });

  it('the snapshot of the next deal (new handId, preflop, new hole cards) hides the menu in the same frame', () => {
    const next = state({ handId: 'hand-8', street: 'preflop', showWindowHandId: null });
    expect(revealTablePhase(next)).toBe('preflop');
    const input = cardRevealMenuInput(next, seat({ holeCards: ['2D', '7S'] }), HERO, null);
    expect(input.lastHandSummaryHandId).toBe('hand-7'); // the ledger summary stays …
    expect(shouldShowCardRevealMenu(input)).toBe(false); // … but never opens the menu
  });

  it('the table moving on to waiting closes it too', () => {
    const waiting = state({ street: 'waiting', showWindowHandId: null });
    expect(shouldShowCardRevealMenu(cardRevealMenuInput(waiting, seat(), HERO, null))).toBe(false);
  });

  it('a winner with a showdown hand name gets no menu', () => {
    const s = state({
      street: 'showdown',
      lastHandLog: { handId: 'hand-7', winners: [{ playerId: HERO, name: 'Ben', amount: 30, handName: 'Paar' }] } as PublicTableState['lastHandLog'],
    });
    expect(shouldShowCardRevealMenu(cardRevealMenuInput(s, seat(), HERO, null))).toBe(false);
  });
});

describe('isShowWindowOpen (server guard)', () => {
  const base = { handPhase: 'complete' as const, handId: 'hand-7', showWindowHandId: 'hand-7', requestedHandId: 'hand-7' };
  it('accepts only the ended hand inside its window', () => {
    expect(isShowWindowOpen(base)).toBe(true);
  });
  it('rejects live hands, stale hand ids and a closed window', () => {
    expect(isShowWindowOpen({ ...base, handPhase: 'betting' })).toBe(false);
    expect(isShowWindowOpen({ ...base, handPhase: 'runout' })).toBe(false);
    expect(isShowWindowOpen({ ...base, handPhase: null, handId: null })).toBe(false);
    expect(isShowWindowOpen({ ...base, requestedHandId: 'hand-6' })).toBe(false);
    expect(isShowWindowOpen({ ...base, showWindowHandId: null })).toBe(false);
  });
});
