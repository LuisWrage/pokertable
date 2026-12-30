import type { PublicTableState } from '../../shared/types/protocol';

/**
 * The line on the felt while the settlement holds the table. It stands instead of the host's "Pizzapause" in the status
 * line: the host cannot lift this halt, so nothing may suggest a break that ends with a tap. Neutral wording, no storage detail.
 */
export function settlementNotice({ settlementError }: Pick<PublicTableState, 'settlementError'>): string | null {
  if (!settlementError) return null;
  return settlementError === 'outbox_full' ? 'Kurze Unterbrechung. Gerade startet keine neue Hand.' : 'Kurze Unterbrechung. Die Abrechnung hängt gerade.';
}
