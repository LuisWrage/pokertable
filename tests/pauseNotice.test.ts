import { describe, expect, it } from 'vitest';
import { pauseNotice } from '../src/utils/pauseNotice';

describe('pauseNotice (2E review fix)', () => {
  it('shows nothing while the table runs', () => {
    expect(pauseNotice({ isPaused: false })).toBeNull();
  });
  it('keeps the host break line', () => {
    expect(pauseNotice({ isPaused: true })).toEqual({ text: 'Pizzapause — das Spiel ist pausiert', alert: false });
  });
  it('replaces the break line with one neutral settlement line', () => {
    expect(pauseNotice({ isPaused: true, settlementError: 'storage_error' })).toEqual({ text: 'Tisch pausiert – die Abrechnung muss geprüft werden.', alert: true });
    expect(pauseNotice({ isPaused: true, settlementError: 'outbox_full' })?.text).toContain('Speicher voll');
  });
});
