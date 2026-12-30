import { describe, expect, it } from 'vitest';
import { settlementNotice } from '../src/utils/settlementNotice';

describe('settlementNotice', () => {
  it('says nothing while the settlement works', () => {
    expect(settlementNotice({})).toBeNull();
  });
  it('is one neutral line for each reason', () => {
    expect(settlementNotice({ settlementError: 'storage_error' })).toBe('Kurze Unterbrechung. Die Abrechnung hängt gerade.');
    expect(settlementNotice({ settlementError: 'outbox_full' })).toBe('Kurze Unterbrechung. Gerade startet keine neue Hand.');
  });
});
