import type { RoomStorageLike } from './persistence/outbox';
import { createCasualEconomyAdapter } from '../shared/engine/economyHooks';
import type { CompletedHandRecord } from '../shared/types/economy';
import { PokerTable } from './pokerTable';
import { ACCOUNT_HEADER, ACCOUNT_UNREACHABLE, json, readJson } from './http';
import { parseSetupFromJson, type SetupStore } from './roomConfig';
import type { SeasonBook, TableAccount } from './table/options';

/** Completed hands a room remembers. */
const MAX_HAND_HISTORY = 50;

/** The longest legal room setup is well below this. */
const MAX_SETUP_BYTES = 4096;

/** One open socket, as the worker hands it over. */
export interface RoomConnection {
  readonly id: string;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

/** The room around the table: its code and its open sockets. */
export interface RoomHost {
  readonly id: string;
  getConnection(id: string): RoomConnection | undefined;
}

/**
 * Server-authoritative No-Limit Hold'em table, one per room code (worker/index.ts).
 *
 * WebSocket:  wss://<host>/parties/main/<ROOM_CODE>
 *   Creator's first connect may carry setup query params: sb, bb, stack, timer, seats, pw
 *   Reconnect query params: pid (playerId), token (seatToken)
 *   Password rooms: every other socket must send `pw` (or a valid pid+token, or authorize later
 *   via seat:join { password }) — until then it receives no state:sync / emoji broadcasts,
 *   only an `error` PASSWORD_REQUIRED / WRONG_PASSWORD.
 *   Flood control: 20 msgs/s per socket (burst 40), max 40 sockets per room.
 * HTTP:
 *   GET  /parties/main/<ROOM_CODE>  -> RoomInfo (configured, hasPassword, blinds, seats taken …)
 *   POST /parties/main/<ROOM_CODE>  -> configure an empty, unconfigured room (JSON RoomSetupInput)
 *
 * The game itself is `PokerTable` (party/pokerTable.ts and party/table/), which knows nothing about sockets.
 */
export default class PokerRoom {
  readonly table: PokerTable;
  readonly handHistory: CompletedHandRecord[] = [];

  constructor(
    readonly room: RoomHost, storage?: RoomStorageLike, onSettled?: () => void, setupStore?: SetupStore, private readonly seasonBook?: SeasonBook,
  ) {
    this.table = new PokerTable({
      roomCode: room.id, storage, onSettled, setupStore, seasonBook,
      economy: createCasualEconomyAdapter((record) => {
        this.handHistory.push(record);
        if (this.handHistory.length > MAX_HAND_HISTORY) this.handHistory.shift();
      }),
      transport: {
        send: (connId, msg) => {
          this.room.getConnection(connId)?.send(JSON.stringify(msg));
        },
        close: (connId, code, reason) => {
          this.room.getConnection(connId)?.close(code, reason);
        },
      },
    });
  }

  async onConnect(conn: RoomConnection, ctx: { request: Request }): Promise<void> {
    let params: Record<string, string> = {};
    try {
      params = Object.fromEntries(new URL(ctx.request.url).searchParams.entries());
    } catch {
      /* malformed URL: treat as plain spectator */
    }
    await this.table.connect(conn.id, params, await this.accountOf(ctx.request));
  }

  /** Who is signed in on this browser, with the RP of this moment. */
  private async accountOf(request: Request): Promise<TableAccount | 'unreachable' | null> {
    const id = request.headers.get(ACCOUNT_HEADER);
    if (!id || !this.seasonBook) return null;
    if (id === ACCOUNT_UNREACHABLE) return 'unreachable';
    try {
      return { id, ...(await this.seasonBook.standing(id, Date.now())) };
    } catch (err) {
      console.error('[room] standing of an account not read', err);
      return 'unreachable';
    }
  }

  async onMessage(message: string | ArrayBuffer | ArrayBufferView, sender: RoomConnection): Promise<void> {
    await this.table.handleRaw(sender.id, typeof message === 'string' ? message : null);
  }

  async onClose(conn: RoomConnection): Promise<void> {
    await this.table.disconnect(conn.id);
  }

  async onError(conn: RoomConnection): Promise<void> {
    await this.table.disconnect(conn.id);
  }

  async onRequest(req: Request): Promise<Response> {
    if (req.method === 'GET') return json(this.table.getRoomInfo());
    if (req.method === 'POST') {
      const setup = parseSetupFromJson(await readJson(req.body, MAX_SETUP_BYTES));
      if (!setup) return json({ error: 'BAD_REQUEST' }, 400);
      const ok = await this.table.configure(setup);
      return ok
        ? json(this.table.getRoomInfo(), 201)
        : json({ error: 'ALREADY_CONFIGURED', ...this.table.getRoomInfo() }, 409);
    }
    return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
  }
}
