import { useCallback, useEffect, useRef } from 'react';
import { clearJoinIntent, readJoinIntent, saveRefusal, saveSummary } from '../competitive/clientSession';
import { abandonOpenSession, settlesOpenSession } from '../competitive/profileStore';
import { claimTable, releaseTable } from '../competitive/tableLock';
import { bookSettlement, readProfile, updateProfile } from './useCompetitiveProfile';
import type { RoomConnection } from './useRoomConnection';
import type { Navigate } from './useRoute';

/** Join errors after which a competitive buy-in goes straight back to the bankroll. */
const JOIN_FAILURES = new Set([
  'RESERVATION_EXPIRED', 'TABLE_FULL', 'BUYIN_OUT_OF_RANGE', 'COMPETITIVE_JOIN_REQUIRED', 'NAME_TAKEN', 'BUYIN_REJECTED', 'INVALID_NAME',
  'ACCOUNT_REQUIRED', 'ACCOUNT_UNREACHABLE', 'ACCOUNT_SEATED', 'TIER_LOCKED', 'ROOM_NOT_FOUND',
]);

/** A Competitive session at this table: from the lobby to the chair, and from the settlement back to the lobby. */
export function useCompetitiveSession(roomCode: string, competitive: boolean, conn: RoomConnection, navigate: Navigate): void {
  const { mySeatIndex, state, competitiveSettlement: settlement, disconnect } = conn;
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
    conn.joinSeat(0, intent.name, {
      competitive: { buyIn: intent.buyIn, strikesInLast24h: intent.strikesInLast24h, currentRp: intent.currentRp },
      ...(intent.matchReservationId ? { matchReservationId: intent.matchReservationId } : {}),
    });
  }, [competitive, conn, mySeatIndex, roomCode]);
  useEffect(() => {
    if (competitive && mySeatIndex !== null) clearJoinIntent(roomCode);
  }, [competitive, mySeatIndex, roomCode]);
  const backToLobby = useCallback(
    (reason: string) => {
      clearJoinIntent(roomCode);
      saveRefusal(reason);
      updateProfile(abandonOpenSession);
      disconnect();
      navigate('/', { replace: true });
    },
    [roomCode, disconnect, navigate],
  );
  // Seat refused: the buy-in goes back to the bankroll and the player returns to the lobby.
  useEffect(() => {
    if (!competitive || mySeatIndex !== null || !readJoinIntent(roomCode)) return;
    const refusal = conn.errors.find((e) => JOIN_FAILURES.has(e.code));
    if (refusal) backToLobby(refusal.message);
  }, [competitive, mySeatIndex, conn.errors, roomCode, backToLobby]);
  // The table answers without this seat and without a settlement: it was started anew and knows nothing of the session.
  useEffect(() => {
    if (!competitive || !state || mySeatIndex !== null || readJoinIntent(roomCode)) return;
    const profile = readProfile();
    if (profile.openSession?.roomCode !== roomCode || (settlement && settlesOpenSession(profile, settlement))) return;
    backToLobby('Der Tisch wurde neu gestartet.');
  }, [competitive, state, mySeatIndex, settlement, roomCode, backToLobby]);

  const satHere = useRef(false);
  useEffect(() => {
    if (mySeatIndex !== null) satHere.current = true;
  }, [mySeatIndex]);

  // Settled (leave, AFK kick, disconnect): book it into the profile and show the summary in the lobby.
  useEffect(() => {
    if (!settlement) return;
    const summary = bookSettlement(settlement);
    // Not booked: the table repeats the end of an earlier session. A new one here goes on, and so does watching.
    if (!summary && (!satHere.current || readProfile().openSession?.roomCode === roomCode)) return;
    if (summary) saveSummary(summary);
    clearJoinIntent(roomCode);
    disconnect();
    navigate('/', { replace: true });
  }, [settlement, roomCode, disconnect, navigate]);
}
