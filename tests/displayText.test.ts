import { describe, expect, it } from 'vitest';
import { actionCountLabel, fmtOnTable } from '../shared/utils/format';

describe('display text (German)', () => {
  it('the ledger counts actions with the singular: 0 Aktionen, 1 Aktion, 2 Aktionen', () => {
    expect(actionCountLabel(0)).toBe('0 Aktionen');
    expect(actionCountLabel(1)).toBe('1 Aktion');
    expect(actionCountLabel(2)).toBe('2 Aktionen');
    expect(actionCountLabel(17)).toBe('17 Aktionen');
  });

  it('amounts on the table are short from a million on, rounded down', () => {
    expect(fmtOnTable(999_999, 100, false)).toBe('999.999');
    expect(fmtOnTable(1_000_000, 100, false)).toBe('1 Mio');
    expect(fmtOnTable(1_259_999, 100, false)).toBe('1,25 Mio');
    expect(fmtOnTable(6_035_000, 100, false)).toBe('6,03 Mio');
    expect(fmtOnTable(1_250_000, 10_000, true)).toBe('125 BB');
  });
});
