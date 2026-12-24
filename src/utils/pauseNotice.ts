import type { PublicTableState } from '../../shared/types/protocol';

/**
 * The one pause line on the felt. A settlement halt replaces the host's "Pizzapause": the host cannot lift it,
 * so the table must not suggest a break that ends with a tap. Neutral wording, no storage detail.
 */
export function pauseNotice(state: Pick<PublicTableState, 'isPaused' | 'settlementError'>): { text: string; alert: boolean } | null {
  if (state.settlementError === 'outbox_full') return { text: 'Tisch pausiert. Speicher voll. Es startet keine neue Hand.', alert: true };
  if (state.settlementError) return { text: 'Tisch pausiert. Die Abrechnung muss geprüft werden.', alert: true };
  return state.isPaused ? { text: 'Pizzapause. Das Spiel ist pausiert.', alert: false } : null;
}
