import type * as Party from 'partykit/server';

/**
 * Platzhalter aus Schritt 1 (Fundament).
 * Der server-autoritative Tisch-Room wird in Schritt 2 vom `poker-server-architect`
 * auf Basis von src/engine/pokerEngine.ts und src/types/protocol.ts gebaut.
 */
export default class PokerRoom implements Party.Server {
  constructor(readonly room: Party.Room) {}

  onConnect(conn: Party.Connection) {
    conn.send(JSON.stringify({ type: 'server:placeholder', roomId: this.room.id }));
  }
}

PokerRoom satisfies Party.Worker;
