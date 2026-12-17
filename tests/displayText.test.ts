import { describe, expect, it } from 'vitest';
import { actionCountLabel } from '../src/components/common/format';
import { buildPresets, multipleLabel } from '../src/components/common/game';
import type { PublicTableState } from '../src/types/protocol';

describe('display text (German)', () => {
  it('the ledger counts actions with the singular: 0 Aktionen, 1 Aktion, 2 Aktionen', () => {
    expect(actionCountLabel(0)).toBe('0 Aktionen');
    expect(actionCountLabel(1)).toBe('1 Aktion');
    expect(actionCountLabel(2)).toBe('2 Aktionen');
    expect(actionCountLabel(17)).toBe('17 Aktionen');
  });

  it('raise multiples show a decimal comma and a multiplication sign', () => {
    expect(multipleLabel(2.2)).toBe('2,2\u00D7');
    expect(multipleLabel(2.5)).toBe('2,5\u00D7');
    expect(multipleLabel(3)).toBe('3\u00D7');
  });

  it('the display changes neither ids nor amounts of the quick sizes', () => {
    const state = { street: 'preflop', currentHighBet: 20, potTotal: 30, config: { bigBlind: 20 } } as unknown as PublicTableState;
    const presets = buildPresets(state, { canFold: true, canCheck: false, canCall: true, canRaise: true, toCall: 20, minTo: 40, maxTo: 2000 } as never);
    expect(presets.map((p) => p.id)).toEqual(['x2.2', 'x2.5', 'x3', 'allin']);
    expect(presets.map((p) => p.amount)).toEqual([44, 50, 60, 2000]);
    expect(presets.map((p) => p.label)).toEqual(['2,2\u00D7', '2,5\u00D7', '3\u00D7', 'All-In']);
  });
});
