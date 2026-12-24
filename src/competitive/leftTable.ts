/**
 * A competitive table that was left without the regular exit (browser back, closed tab): the lobby asks that table
 * what became of the seat. Only an answer of the table moves chips, a missing one never does.
 */
import type { StoredSession } from '../room/roomSession';
import { CLOSED, openRoomSocket } from '../room/roomSocket';
import type { CompetitiveSessionSettlement, ServerMessage } from '../../shared/types/protocol';
import { settlesOpenSession, type CompetitiveProfile } from './profileStore';

export type LeftTableAnswer =
  /** The seat was settled: book it. */
  | { kind: 'settled'; settlement: CompetitiveSessionSettlement }
  /** Still seated: the player can go back. */
  | { kind: 'seated' }
  /** The table knows nothing about this session: the buy-in goes back. */
  | { kind: 'unknown' };

const UNKNOWN_SESSION = new Set(['SESSION_EXPIRED', 'INVALID_SEAT_TOKEN', 'ROOM_NOT_FOUND']);

/** What a message says about the open session, or null when it says nothing. */
export function readLeftTable(msg: ServerMessage, playerId: string, profile: Pick<CompetitiveProfile, 'openSession' | 'bookedSettlements'>): LeftTableAnswer | null {
  if (msg.type === 'competitive:sessionSettled') {
    return settlesOpenSession(profile, msg.settlement) ? { kind: 'settled', settlement: msg.settlement } : null;
  }
  if (msg.type === 'error') return UNKNOWN_SESSION.has(msg.code) ? { kind: 'unknown' } : null;
  if (msg.type !== 'state:sync') return null;
  // The table hands a waiting settlement over before its first state: no seat and no settlement means no session.
  return { kind: msg.state.seats.some((s) => s?.playerId === playerId) ? 'seated' : 'unknown' };
}

/** Asks until the table answers or `signal` aborts (then null). The seat stays as it is. */
export function askLeftTable(room: string, session: StoredSession, profile: () => CompetitiveProfile, signal: AbortSignal): Promise<LeftTableAnswer | null> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve(null);
    const socket = openRoomSocket(room, () => ({ pid: session.playerId, token: session.seatToken }));
    const finish = (answer: LeftTableAnswer | null) => {
      signal.removeEventListener('abort', onAbort);
      socket.close();
      resolve(answer);
    };
    const onAbort = () => finish(null);
    signal.addEventListener('abort', onAbort);
    socket.addEventListener('message', (ev: MessageEvent) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(ev.data)) as ServerMessage;
      } catch {
        return;
      }
      const answer = readLeftTable(msg, session.playerId, profile());
      if (answer) finish(answer);
    });
    // Too many people at the table: it did not get to answering. Asked again later.
    socket.addEventListener('close', (ev) => {
      if (ev.code === CLOSED.full) finish(null);
    });
  });
}
