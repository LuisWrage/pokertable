import { describe, expect, it } from 'vitest';
import { computeActionOptions } from '../src/components/common/game';
import type { PublicSeatState, PublicTableState } from '../shared/types/protocol';

const me = { seatIndex: 0, status: 'active', stack: 900, currentBet: 100 } as PublicSeatState;
const table = (more: Partial<PublicTableState> = {}) =>
  ({ street: 'flop', isPaused: false, activeSeatIndex: 0, currentHighBet: 150, minRaiseTo: 250, ...more }) as PublicTableState;

describe('what the own turn offers', () => {
  it('offers a raise from the least allowed amount up to the whole stack', () => {
    expect(computeActionOptions(table(), me)).toMatchObject({ isMyTurn: true, toCall: 50, canRaise: true, minTo: 250, maxTo: 1000 });
  });

  it('offers no raise when the table does not accept one', () => {
    expect(computeActionOptions(table({ raiseAllowed: false }), me)).toMatchObject({ canRaise: false, callAmount: 50 });
  });

  it('offers no raise when the call takes the whole stack', () => {
    expect(computeActionOptions(table({ currentHighBet: 2000, minRaiseTo: 3000 }), me)).toMatchObject({ canRaise: false, callAmount: 900, callIsAllIn: true });
  });

  it('offers nothing while the table is paused or somebody else is to act', () => {
    expect(computeActionOptions(table({ isPaused: true }), me).isMyTurn).toBe(false);
    expect(computeActionOptions(table({ activeSeatIndex: 3 }), me).isMyTurn).toBe(false);
  });
});
