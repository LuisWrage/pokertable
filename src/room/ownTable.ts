/** A table of one's own before anybody sits at it. */
import { askServer } from '../utils/ownServer';
import type { CreateParams } from './roomSession';

const address = (room: string) => `/parties/main/${encodeURIComponent(room)}`;

/**
 * Gives the table its rules before anybody gets the link, so a friend who is faster than its creator already finds
 * them. Without an answer the creator's first connection brings the same rules (`connectQuery`).
 */
export async function openOwnTable(room: string, rules: CreateParams): Promise<void> {
  await askServer(address(room), { method: 'POST', body: rules });
}
