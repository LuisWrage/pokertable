/** A table of one's own before anybody sits at it: give it its rules, ask whether it exists. */
import { splitInviteCode } from '../../shared/utils/tableCodes';
import { askServer } from '../utils/ownServer';
import { readRecentRooms } from '../utils/recentRooms';
import type { CreateParams } from './roomSession';

const address = (room: string) => `/parties/main/${encodeURIComponent(room)}`;

/**
 * Gives the table its rules before anybody gets the link, so a friend who is faster than its creator already finds
 * them. Without an answer the creator's first connection brings the same rules (`connectQuery`).
 */
export async function openOwnTable(room: string, rules: CreateParams): Promise<void> {
  await askServer(address(room), { method: 'POST', body: rules });
}

/** True only when the server says that nobody opened this table: a wrong code, or one that was given up long ago. */
export async function isUnknownTable(room: string, signal?: AbortSignal): Promise<boolean> {
  const answer = await askServer(address(room), { signal });
  if (answer.kind !== 'ok') return false;
  const { configured, seatsTaken } = answer.body as { configured?: unknown; seatsTaken?: unknown };
  return configured === false && seatsTaken === 0;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The private or own table played last, if it was within a day and still exists. */
export async function askLastTable(signal: AbortSignal): Promise<{ code: string; blinds: string; seatsTaken: number } | null> {
  const [last] = readRecentRooms(1);
  if (!last || Date.now() - last.at > DAY_MS) return null;
  const answer = await askServer(address(splitInviteCode(last.code).roomCode), { signal });
  if (answer.kind !== 'ok') return null;
  const { configured, seatsTaken, smallBlind, bigBlind } = answer.body as Record<string, unknown>;
  return configured === true && typeof seatsTaken === 'number' ? { code: last.code, blinds: `${String(smallBlind)}/${String(bigBlind)}`, seatsTaken } : null;
}
