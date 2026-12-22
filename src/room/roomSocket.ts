import PartySocket from 'partysocket';

function partyHost(): string {
  const env = (import.meta.env as Record<string, string | undefined>).VITE_PARTYKIT_HOST;
  if (env) return env;
  // Dev (Vite on :5173) talks to the local PartyKit dev server on :1999.
  // A production build is served by PartyKit itself, so the socket uses the same origin.
  return import.meta.env.DEV ? `${window.location.hostname}:1999` : window.location.host;
}

/** Close codes after which the server does not want this socket back by itself (`CLOSE_CODES` in pokerTable.ts). */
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
    host: partyHost(),
    party: 'main',
    room,
    disableNameValidation: true,
    query,
    // Spread out, so a restarted server does not get everybody in the same moment.
    minReconnectionDelay: 300 + Math.random() * 400,
    reconnectionDelayGrowFactor: 1.6,
    maxReconnectionDelay: 4000,
    shouldReconnectOnClose: (ev) => !FINAL.has(ev.code),
  });
}
