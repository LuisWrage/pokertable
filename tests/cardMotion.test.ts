import { describe, expect, it } from 'vitest';
import {
  BOARD_STAGGER_S, BOARD_TURN_AT_S, BOARD_TURN_S, DEAL_AFTER_CLEAR_S, REVEAL_STAGGER_S, REVEAL_TURN_S, boardReadS, dealDelayS, dealLeadS, dealOrder, ownCardsReadS,
} from '../src/config/cardMotion';
import { BOARD_DEAL_MS, FLOP_STAGGER_MS, REVEAL_HOLD_MS } from '../src/utils/showdownStages';
import type { PublicSeatState, PublicTableState } from '../shared/types/protocol';

const seat = (hasCards: boolean) => ({ hasCards }) as PublicSeatState;
const table = (over: Partial<PublicTableState>) => ({ handId: 'h1', board: [], seats: [], ...over }) as unknown as PublicTableState;

describe('card motion', () => {
  it('deals to the left of the dealer first, the dealer last, and skips seats without cards', () => {
    const seats = [seat(true), null, seat(true), seat(false), seat(true)];
    expect([0, 2, 4].map((i) => dealOrder(seats, 2, i))).toEqual([1, 2, 0]);
    expect(dealOrder(seats, -1, 0)).toBe(0);
    expect(dealOrder([], 0, 0)).toBe(0);
  });

  it('waits for the old cards only when some are lying on the table', () => {
    const next = table({ handId: 'h2' });
    expect(dealLeadS(null, next)).toBe(0);
    expect(dealLeadS(table({ seats: [seat(false), null] }), next)).toBe(0);
    expect(dealLeadS(table({ board: ['AS'] }), next)).toBe(DEAL_AFTER_CLEAR_S);
    expect(dealLeadS(table({ seats: [seat(true), null] }), next)).toBe(DEAL_AFTER_CLEAR_S);
    expect(dealLeadS(table({ handId: 'h2', board: ['AS'] }), next)).toBe(0);
  });

  it('keeps inside the times the showdown phases reserve for the cards', () => {
    expect(Math.round((BOARD_TURN_AT_S + BOARD_TURN_S) * 1000)).toBeLessThanOrEqual(BOARD_DEAL_MS);
    expect(Math.round(2 * BOARD_STAGGER_S * 1000)).toBeLessThanOrEqual(FLOP_STAGGER_MS);
    expect((0.04 + REVEAL_STAGGER_S + REVEAL_TURN_S) * 1000).toBeLessThan(REVEAL_HOLD_MS);
  });

  it('has the own cards of a full table readable about a second after the deal', () => {
    expect(ownCardsReadS(8)).toBeLessThan(1);
    expect(ownCardsReadS(8)).toBeGreaterThan(dealDelayS(8, 1));
  });

  it('names a new board card after the sweep and its turn', () => {
    expect(boardReadS(0, 0.5)).toBe(0);
    expect(boardReadS(3, 0.5)).toBeGreaterThan(boardReadS(1, 0.5));
    expect(boardReadS(1, 0.5)).toBeGreaterThan(0.5 + BOARD_TURN_AT_S);
  });
});
