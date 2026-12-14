/**
 * Cloudflare Workers entry (PartyServer), replacing the shut-down hosted PartyKit platform.
 *
 * Thin adapter only: the existing PartyKit room class in party/pokerRoom.ts runs unchanged.
 * Each room is a Durable Object named after the room code; the client keeps talking to
 * /parties/main/<ROOM_CODE> on the same origin, and everything else is served from dist/.
 */
import { Server, routePartykitRequest, type Connection, type ConnectionContext } from 'partyserver';
import type * as Party from 'partykit/server';
import PokerRoom from '../party/pokerRoom';

type Env = { Main: DurableObjectNamespace; ASSETS: Fetcher };

export class Main extends Server<Env> {
  private poker: PokerRoom | null = null;

  /** Lazily built: the room name is only known once the first request arrives. */
  private get room(): PokerRoom {
    if (!this.poker) {
      const roomShim = {
        id: this.name,
        getConnection: (id: string) => this.getConnection(id),
      } as unknown as Party.Room;
      this.poker = new PokerRoom(roomShim);
    }
    return this.poker;
  }

  onConnect(conn: Connection, ctx: ConnectionContext) {
    return this.room.onConnect(conn as unknown as Party.Connection, ctx as unknown as Party.ConnectionContext);
  }

  onMessage(conn: Connection, message: string | ArrayBuffer | ArrayBufferView) {
    return this.room.onMessage(message, conn as unknown as Party.Connection);
  }

  onClose(conn: Connection) {
    return this.room.onClose(conn as unknown as Party.Connection);
  }

  onError(conn: Connection) {
    return this.room.onError(conn as unknown as Party.Connection);
  }

  onRequest(req: Request) {
    return this.room.onRequest(req as unknown as Party.Request);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return (await routePartykitRequest(request, env)) ?? env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
