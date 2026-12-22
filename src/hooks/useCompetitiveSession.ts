import { useEffect, useRef } from 'react';
import { clearJoinIntent, readJoinIntent, saveRefusal, saveSummary } from '../competitive/clientSession';
import { abandonOpenSession } from '../competitive/profileStore';
import { claimTable, releaseTable } from '../competitive/tableLock';
import { bookSettlement, readProfile, updateProfile } from './useCompetitiveProfile';
import type { RoomConnection } from './useRoomConnection';
import type { Navigate } from './useRoute';

/** Join errors after which a competitive buy-in goes straight back to the bankroll. */
const JOIN_FAILURES = new Set(['RESERVATION_EXPIRED', 'TABLE_FULL', 'BUYIN_OUT_OF_RANGE', 'COMPETITIVE_JOIN_REQUIRED', 'NAME_TAKEN', 'BUYIN_REJECTED', 'INVALID_NAME']);

/** A Competitive session at this table: from the lobby to the chair, and from the settlement back to the lobby. */
export function useCompetitiveSession(roomCode: string, competitive: boolean, conn: RoomConnection, navigate: Navigate): void {
  const { mySeatIndex } = conn;
  // The lobby of another tab must not settle a table that is open here.
  useEffect(() => {
    if (readProfile().openSession?.roomCode !== roomCode) return;
    void claimTable(roomCode);
    return () => releaseTable(roomCode);
  }, [roomCode]);

  // Lobby -> table: sit down with the chosen buy-in (the server picks the chair).
  const joinSent = useRef(false);
  useEffect(() => {
    if (!competitive || conn.status !== 'open' || mySeatIndex !== null || joinSent.current) return;
    const intent = readJoinIntent(roomCode);
    if (!intent) return;
    joinSent.current = true;
    conn.joinSeat(0, intent.name, { buyIn: intent.buyIn, strikesInLast24h: intent.strikesInLast24h, currentRp: intent.currentRp }, intent.matchReservationId);
  }, [competitive, conn, mySeatIndex, roomCode]);
  useEffect(() => {
    if (competitive && mySeatIndex !== null) clearJoinIntent(roomCode);
  }, [competitive, mySeatIndex, roomCode]);
  // Seat refused: the buy-in goes back to the bankroll and the player returns to the lobby.
  useEffect(() => {
    if (!competitive || mySeatIndex !== null || !readJoinIntent(roomCode)) return;
    const refusal = conn.errors.find((e) => JOIN_FAILURES.has(e.code));
    if (!refusal) return;
    clearJoinIntent(roomCode);
    saveRefusal(refusal.message);
    updateProfile(abandonOpenSession);
    conn.disconnect();
    navigate('/', { replace: true });
  }, [competitive, mySeatIndex, conn, roomCode, navigate]);

  // Settled (leave, AFK kick, disconnect): book it into the profile and show the summary in the lobby.
  const { competitiveSettlement: settlement, disconnect } = conn;
  useEffect(() => {
    if (!settlement) return;
    const summary = bookSettlement(settlement);
    // Not booked: the table repeats the end of an earlier session. A new one here goes on, otherwise it is over.
    if (!summary && readProfile().openSession?.roomCode === roomCode) return;
    if (summary) saveSummary(summary);
    clearJoinIntent(roomCode);
    disconnect();
    navigate('/', { replace: true });
  }, [settlement, roomCode, disconnect, navigate]);
}
