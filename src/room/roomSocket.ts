import { site } from '#platform/server';
import { introduction } from '#platform/socket';
import PartySocket from 'partysocket';

/** Close codes after which the server does not want this socket back by itself (`CLOSE_CODES` in party/table/options.ts). */
export const CLOSED = {
  /** Flooding, too many wrong passwords, or a table that does not exist. */
  refused: 1008,
  full: 1013,
  /** Waited at the password prompt while others needed the place. */
  madeRoom: 4001,
} as const;
const FINAL: ReadonlySet<number> = new Set(Object.values(CLOSED));

/** Socket to one table. A lost connection is tried again at once, then at growing intervals of at most four seconds. */
export function openRoomSocket(room: string, query: () => Record<string, string>): PartySocket {
  return new PartySocket({
    host: new URL(site()).host,
    party: 'main',
    room,
    disableNameValidation: true,
    query: async () => ({ ...query(), ...(await introduction()) }),
    // Spread out, so a restarted server does not get everybody in the same moment.
    minReconnectionDelay: 300 + Math.random() * 400,
    reconnectionDelayGrowFactor: 1.6,
    maxReconnectionDelay: 4000,
    shouldReconnectOnClose: (ev) => !FINAL.has(ev.code),
  });
}
