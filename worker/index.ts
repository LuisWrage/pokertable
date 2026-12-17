/**
 * Cloudflare Workers entry (PartyServer), replacing the shut-down hosted PartyKit platform.
 *
 * Thin adapter only: the existing PartyKit room class in party/pokerRoom.ts runs unchanged.
 * Each room is a Durable Object named after the room code; the client keeps talking to
 * /parties/main/<ROOM_CODE> on the same origin, and everything else is served from dist/.
 */
import { Server, routePartykitRequest, type Connection, type ConnectionContext } from 'partyserver';
import type * as Party from 'partykit/server';
import type { RoomStorageLike } from '../party/persistence/outbox';
import type { D1Like } from '../party/persistence/ingest';
import { ledgerSender, runTransport, WAKE_DELAY_MS } from '../party/persistence/transport';
import { parseCompetitiveRoomCode } from '../party/roomConfig';
import PokerRoom from '../party/pokerRoom';
import { MatchDirectory, bracketOfCode, type MatchEnv } from './matchDirectory';

export { MatchDirectory };

/**
 * LEDGER_DB (2F): the global ledger (D1). Bound ONLY in wrangler.ledger-local.jsonc (local D1 simulation). Without
 * it the rooms keep enqueueing and no transport runs, exactly as before 2F.
 */
type Env = MatchEnv & { ASSETS: Fetcher; LEDGER_DB?: D1Like };

export class Main extends Server<Env> {
  private poker: PokerRoom | null = null;

  /** Lazily built: the room name is only known once the first request arrives. */
  private get room(): PokerRoom {
    if (!this.poker) {
      const roomShim = {
        id: this.name,
        getConnection: (id: string) => this.getConnection(id),
      } as unknown as Party.Room;
      const transport = !!this.env.LEDGER_DB && !!parseCompetitiveRoomCode(this.name);
      this.poker = new PokerRoom(roomShim, this.ctx.storage as unknown as RoomStorageLike,
        transport ? () => this.ctx.waitUntil(this.wakeTransport()) : undefined);
      // Recovery after a restart or eviction: pending rows are delivered without waiting for the next hand.
      if (transport) this.ctx.waitUntil(this.wakeTransport());
      const dir = this.env.MatchDirectory;
      if (dir && this.poker.table.publicCasual) {
        const code = this.name;
        const stub = dir.get(dir.idFromName('global'));
        this.poker.table.onCasualReport = r => this.ctx.waitUntil(stub.casualReport(code, r));
      }
    }
    return this.poker;
  }

  /** Deliver soon: an alarm in WAKE_DELAY_MS unless one is already set earlier. */
  private async wakeTransport(): Promise<void> {
    const at = Date.now() + WAKE_DELAY_MS;
    try {
      const current = await this.ctx.storage.getAlarm();
      if (current === null || current > at) await this.ctx.storage.setAlarm(at);
    } catch {
      // Codex review (wake): record a failed alarm write. The next access or settled hand tries again.
      console.error(JSON.stringify({ evt: 'outbox_wake_failed', room: this.name }));
    }
  }

  async onAlarm() {
    if (!parseCompetitiveRoomCode(this.name)) return;
    const room = this.room; // apply room migrations on cold wake
    const db = this.env.LEDGER_DB;
    const log = (line: Record<string, string | number | null>) => console.error(JSON.stringify(line));
    const run = await runTransport(this.ctx.storage as unknown as RoomStorageLike, Date.now(),
      db ? ledgerSender(db, this.name, log) : undefined);
    room.table.outboxDrained(); // lifts an outbox_full halt once there is room again
    if (run.nextAlarmMs !== null) await this.ctx.storage.setAlarm(run.nextAlarmMs);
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

  /* Matchmaking RPC (only callable by other Durable Objects / the worker, never from the internet). */

  private matchTable() {
    const table = this.room.table;
    const bracket = bracketOfCode(this.name);
    const dir = this.env.MatchDirectory;
    if (bracket && dir) {
      const stub = dir.get(dir.idFromName('global'));
      const code = this.name;
      table.attachMatchmaker({
        pool: bracket.pool,
        confirmed: (id) => this.ctx.waitUntil(stub.confirmed(code, id)),
        report: (r) => this.ctx.waitUntil(stub.report(code, r)),
      });
    }
    return table;
  }

  async mmHold(h: { reservationId: string; playerId: string; seatIndex: number; expiresAt: number }): Promise<boolean> {
    return this.matchTable().matchHold(h);
  }

  async mmRelease(reservationId: string): Promise<void> {
    this.matchTable().matchRelease(reservationId);
  }

  async mmFill(count: number): Promise<number> {
    return this.matchTable().matchFill(count);
  }

  async mmReleaseSim(): Promise<number> {
    return this.matchTable().matchReleaseSim();
  }

  async mmFreeSeats(): Promise<number[]> {
    return this.matchTable().matchFreeSeats();
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/match/')) {
      // Matchmaking is only active once the MatchDirectory binding exists (needs an approved deploy).
      if (!env.MatchDirectory) return new Response(JSON.stringify({ error: 'MATCHMAKING_OFF' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
      return env.MatchDirectory.get(env.MatchDirectory.idFromName('global')).fetch(request);
    }
    return (await routePartykitRequest(request, env)) ?? env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
