import { useEffect, useRef } from 'react';
import PartySocket from 'partysocket';
import { readSummary, saveSummary, type CompetitiveSummary } from '../competitive/clientSession';
import { abandonOpenSession, applySettlement } from '../competitive/profileStore';
import type { ServerMessage } from '../types/protocol';
import { loadSession, PARTY_NAME, partyHost } from './useRoomConnection';
import { useCompetitiveProfile } from './useCompetitiveProfile';

/** How long the lobby waits for a table to settle an abandoned session before booking the buy-in back. */
const RECOVERY_TIMEOUT_MS = 15_000;

/**
 * A competitive buy-in whose table was left without the regular exit (browser back, closed tab): the lobby asks that
 * table once to settle the seat (`seat:leave` when still seated, or the stored settlement after a 90 s disconnect).
 * No answer in time: the buy-in goes back to the bankroll without RP. Calls `onSummary` when a settlement arrived.
 */
export function useCompetitiveRecovery(onSummary: (s: CompetitiveSummary) => void): void {
  const { profile, update } = useCompetitiveProfile();
  const open = profile.openSession;
  const roomCode = open?.roomCode ?? null;
  const cb = useRef(onSummary);
  cb.current = onSummary;

  useEffect(() => {
    if (!roomCode) return;
    if (readSummary()?.settlement.roomCode === roomCode) return;
    if (window.location.pathname.toUpperCase().includes(roomCode.toUpperCase())) return; // still at that table
    const sess = loadSession(roomCode);
    if (!sess) {
      update(abandonOpenSession);
      return;
    }
    let done = false;
    const socket = new PartySocket({
      host: partyHost(),
      party: PARTY_NAME,
      room: roomCode,
      disableNameValidation: true,
      maxRetries: 2,
      query: { pid: sess.playerId, token: sess.seatToken },
    });
    const finish = () => {
      done = true;
      window.clearTimeout(timer);
      socket.close();
    };
    const timer = window.setTimeout(() => {
      if (done) return;
      finish();
      update(abandonOpenSession);
    }, RECOVERY_TIMEOUT_MS);
    let leaveSent = false;
    socket.addEventListener('message', (ev: MessageEvent) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(ev.data)) as ServerMessage;
      } catch {
        return;
      }
      if (msg.type === 'state:sync' && !leaveSent) {
        if (msg.state.seats.some((s) => s?.playerId === sess.playerId)) {
          leaveSent = true;
          socket.send(JSON.stringify({ type: 'seat:leave' }));
        }
      } else if (msg.type === 'competitive:sessionSettled' && msg.settlement.roomCode === roomCode && !done) {
        finish();
        const before = profile.rp;
        const now = Date.now();
        const next = update((p) => applySettlement(p, msg.settlement, now));
        const summary: CompetitiveSummary = {
          settlement: msg.settlement,
          rpBefore: before,
          rpAfter: next.rp,
          bankrollAfter: next.bankroll,
          lockedUntil: next.competitiveLockedUntil,
        };
        saveSummary(summary);
        cb.current(summary);
      } else if (msg.type === 'error' && (msg.code === 'SESSION_EXPIRED' || msg.code === 'INVALID_SEAT_TOKEN') && !done) {
        finish();
        update(abandonOpenSession);
      }
    });
    return () => {
      if (!done) {
        done = true;
        window.clearTimeout(timer);
        socket.close();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per dangling room
  }, [roomCode]);
}
