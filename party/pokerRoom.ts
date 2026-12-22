import type { RoomStorageLike } from './persistence/outbox';
import type * as Party from 'partykit/server';
import { createCasualEconomyAdapter } from '../src/engine/economyHooks';
import type { CompletedHandRecord } from '../src/types/economy';
import { PokerTable } from './pokerTable';
import { readJson } from './readJson';
import { parseSetupFromJson } from './roomConfig';

/** Completed hands kept in room memory (Build 1: no DB). Phase 2 persists via its own adapter. */
const MAX_HAND_HISTORY = 50;

/** The longest legal room setup is well below this. */
const MAX_SETUP_BYTES = 4096;

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
  });
}

/**
 * Server-authoritative No-Limit Hold'em table (PartyKit party "main").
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
 * All game logic lives in the transport-agnostic `PokerTable` (party/pokerTable.ts).
 */
export default class PokerRoom implements Party.Server {
  readonly table: PokerTable;
  readonly handHistory: CompletedHandRecord[] = [];

  constructor(readonly room: Party.Room, storage?: RoomStorageLike, onSettled?: () => void) {
    this.table = new PokerTable({
      roomCode: room.id, storage, onSettled,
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

  async onConnect(conn: Party.Connection, ctx: Party.ConnectionContext): Promise<void> {
    let params: Record<string, string> = {};
    try {
      params = Object.fromEntries(new URL(ctx.request.url).searchParams.entries());
    } catch {
      /* malformed URL: treat as plain spectator */
    }
    await this.table.connect(conn.id, params);
  }

  async onMessage(message: string | ArrayBuffer | ArrayBufferView, sender: Party.Connection): Promise<void> {
    await this.table.handleRaw(sender.id, typeof message === 'string' ? message : null);
  }

  async onClose(conn: Party.Connection): Promise<void> {
    await this.table.disconnect(conn.id);
  }

  async onError(conn: Party.Connection): Promise<void> {
    await this.table.disconnect(conn.id);
  }

  async onRequest(req: Party.Request): Promise<Response> {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
    if (req.method === 'GET') return json(this.table.getRoomInfo());
    if (req.method === 'POST') {
      const setup = parseSetupFromJson(await readJson(req.body as ReadableStream<Uint8Array> | null, MAX_SETUP_BYTES));
      if (!setup) return json({ error: 'BAD_REQUEST' }, 400);
      const ok = await this.table.configure(setup);
      return ok
        ? json(this.table.getRoomInfo(), 201)
        : json({ error: 'ALREADY_CONFIGURED', ...this.table.getRoomInfo() }, 409);
    }
    return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
  }
}

PokerRoom satisfies Party.Worker;
