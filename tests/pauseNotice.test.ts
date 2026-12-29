import { describe, expect, it } from 'vitest';
import { pauseNotice } from '../src/utils/pauseNotice';

describe('pauseNotice', () => {
  it('shows nothing while the table runs', () => {
    expect(pauseNotice({ isPaused: false })).toBeNull();
  });
  it('keeps the host break line', () => {
    expect(pauseNotice({ isPaused: true })).toEqual({ text: 'Pizzapause. Gleich geht es weiter.', alert: false });
  });
  it('replaces the break line with one neutral settlement line', () => {
    expect(pauseNotice({ isPaused: true, settlementError: 'storage_error' })).toEqual({ text: 'Kurze Unterbrechung. Die Abrechnung hängt gerade.', alert: true });
    expect(pauseNotice({ isPaused: true, settlementError: 'outbox_full' })?.text).toBe('Kurze Unterbrechung. Gerade startet keine neue Hand.');
  });
});
