/**
 * Entry of the site on Cloudflare Workers. Each room is a Durable Object named after its room code and holds one
 * `PokerRoom`; the browser talks to /parties/main/<ROOM_CODE> on the same origin. Matchmaking, accounts and the
 * operator route have their own paths, everything else is a file from dist/.
 */
import { Server, routePartykitRequest, type Connection, type ConnectionContext } from 'partyserver';
import type { RoomStorageLike } from '../party/persistence/outbox';
import type { D1Like } from '../party/persistence/ingest';
import { ledgerSender, runTransport, WAKE_DELAY_MS } from '../party/persistence/transport';
import { ACCOUNT_HEADER, ACCOUNT_UNREACHABLE, json, readJson } from '../party/http';
import { budgetOf, overBudget } from './addressBudget';
import { parseCompetitiveRoomCode, type SavedSetup, type SetupStore } from '../party/roomConfig';
import { isIntroRound, isListableCode } from '../shared/utils/tableCodes';
import type { ServerMessage } from '../shared/types/protocol';
import PokerRoom, { type RoomHost } from '../party/pokerRoom';
import type { HandShelf } from '../party/table/keptHands';
import type { Seated } from '../party/table/model';
import { CLOSE_CODES, type SeasonBook } from '../party/table/options';
import { MatchDirectory, bracketOfCode } from './matchDirectory';
import { checkedResume, opsStatus, poolMismatches, tokenMatches, type OpsResult } from '../party/persistence/ops';
import { getServerByName } from 'partyserver';
import { accountsEnabled, handleAccount } from './accounts';
import { handleAppPush, type AppPushEnv } from './apns';
import { forgetUnfinished } from './appAccounts';
import { type AppCall, forApp, siteAssociation, throughDoor } from './appDoor';
import { redeemTicket } from './appTickets';
import { EveningBook, handleEvenings } from './evenings';
import { D1HandShelf } from './handShelf';
import { KeptBookings } from './keptBookings';
import { eveningPage, handPage, roomPage } from './linkPreview';
import { logFailure } from './logFailure';
import { bringsRules, gateParty } from './partyGate';
import { handleHands } from './sharedHands';
import { handlePush, pushBook } from './push';
import { handleRefill } from './refill';
import { D1SeasonBook } from './seasonBook';
import { sessionAccount } from './sessions';
import { forgetSocially, handleSocial, signedOutSocially, type SocialEnv } from './social';
import { SocialHub } from './socialHub';

export { MatchDirectory, SocialHub };

/**
 * LEDGER_DB: the global ledger (D1). Without this binding the rooms keep their settled hands and nothing is sent.
 */
type Env = SocialEnv & AppPushEnv & { ASSETS: Fetcher; LEDGER_DB?: D1Like;
  /** Operator token. Unset = the /ops/ route does not exist (404). Set only as a Worker secret. */
  OPS_TOKEN?: string };

export class Main extends Server<Env> {
  private poker: PokerRoom | null = null;
  private kept: KeptBookings | null = null;

  /** The storage of this object, in the words of the room. */
  private get store(): RoomStorageLike {
    return this.ctx.storage as unknown as RoomStorageLike;
  }

  /** Builds the room, which brings its storage up to date, before somebody works on that storage alone. */
  private prepare(): PokerRoom {
    return this.room;
  }

  /** Lazily built: the room name is only known once the first request arrives. */
  private get room(): PokerRoom {
    if (!this.poker) {
      const host: RoomHost = {
        id: this.name,
        getConnection: (id: string) => this.getConnection(id),
      };
      const transport = !!this.env.LEDGER_DB && !!parseCompetitiveRoomCode(this.name);
      this.poker = new PokerRoom(host, this.store,
        transport ? () => this.ctx.waitUntil(this.wakeTransport()) : undefined, this.setupStore(), this.seasonBook(), this.handShelf());
      // Recovery after a restart or eviction: pending rows are delivered without waiting for the next hand.
      if (transport) this.ctx.waitUntil(this.wakeTransport());
      // Report rows settled under the wrong pool before the code fixed it (read-only, one log line).
      const pool = bracketOfCode(this.name)?.pool ?? null;
      if (pool) {
        try {
          const m = poolMismatches(this.store, pool);
          if (m.rows) console.error(JSON.stringify({ evt: 'outbox_pool_mismatch', room: this.name, rows: m.rows, firstSeq: m.firstSeq }));
        } catch (err) {
          logFailure('outbox_pool_check_failed', err, { room: this.name });
        }
      }
      // A matchmaker room re-attaches itself on every (re)start. Its pool is fixed by the code, so no local
      // sims arrive; without the listener it would never report, the directory (in memory, empty after a deploy)
      // would never re-learn it, and a person waiting at a practice table would get no opponents.
      if (bracketOfCode(this.name) && this.env.MatchDirectory) this.matchTable();
      const dir = this.env.MatchDirectory;
      // A CLUB room may turn out to be public (its setup says so); a private one never reports and leases no names.
      const club = isListableCode(this.name);
      if (dir && club) {
        const code = this.name;
        const stub = dir.get(dir.idFromName('global'));
        this.poker.table.onCasualReport = r => this.ctx.waitUntil(stub.casualReport(code, r));
      }
      if (dir && (club || isIntroRound(this.name) || bracketOfCode(this.name)?.pool === 'practice')) {
        const code = this.name;
        const stub = dir.get(dir.idFromName('global'));
        this.poker.table.attachRegulars({
          lease: (count, exclude) => stub.leaseRegulars(code, count, exclude),
          renew: (names) => stub.renewRegulars(code, names),
          release: (names) => this.ctx.waitUntil(stub.releaseRegulars(code, names).catch(err => logFailure('regulars_release_failed', err, { room: code }))),
        });
      }
    }
    return this.poker;
  }

  /** RP and challenges of the accounts. A booking that is under way keeps the room awake until it is through. */
  private seasonBook(): SeasonBook | undefined {
    const bookings = this.bookings();
    if (!bookings || !accountsEnabled(this.env)) return undefined;
    const book = new D1SeasonBook(this.env.LEDGER_DB);
    const awake = <T>(booking: Promise<T>): Promise<T> => {
      this.ctx.waitUntil(booking.catch(() => undefined));
      return booking;
    };
    return {
      standing: (id, now) => book.standing(id, now),
      count: (...booking) => awake(bookings.count(...booking)),
      meet: (...booking) => awake(bookings.meet(...booking)),
      settle: (...booking) => awake(bookings.settle(...booking)),
    };
  }

  /** Shared hands. One that is being written keeps the room awake until it is through. */
  private handShelf(): HandShelf | undefined {
    if (!this.env.LEDGER_DB) return undefined;
    const shelf = new D1HandShelf(this.env.LEDGER_DB);
    return {
      put: (...hand) => {
        const written = shelf.put(...hand);
        this.ctx.waitUntil(written.catch(() => undefined));
        return written;
      },
    };
  }

  private bookings(): KeptBookings | null {
    if (!accountsEnabled(this.env)) return null;
    return (this.kept ??= new KeptBookings(this.ctx.storage.kv, new D1SeasonBook(this.env.LEDGER_DB), (at) => this.ctx.waitUntil(this.wakeBy(at))));
  }

  /** The one alarm of the room, set for whatever comes first. */
  private async wakeBy(at: number): Promise<void> {
    const current = await this.ctx.storage.getAlarm();
    if (current === null || current > at) await this.ctx.storage.setAlarm(at);
  }

  /** Rules of a table made by a player, kept until nobody opened it for SETUP_KEPT_MS. */
  private setupStore(): SetupStore {
    const { storage } = this.ctx;
    const keep = () => {
      storage.kv.put(USED_KEY, Date.now());
      this.ctx.waitUntil(this.wakeBy(Date.now() + SETUP_KEPT_MS));
    };
    return {
      load: () => {
        const saved = storage.kv.get<SavedSetup>(SETUP_KEY) ?? null;
        if (saved) keep();
        return saved;
      },
      save: (setup) => {
        storage.kv.put(SETUP_KEY, setup);
        keep();
      },
    };
  }

  /**
   * Deliver soon: an alarm in WAKE_DELAY_MS at the latest. Resolves true only when an alarm
   * is proven to exist afterwards (already set, or written now). A failure is logged and reported to the
   * caller; the next access or settled hand tries again.
   */
  private async wakeTransport(): Promise<boolean> {
    try {
      await this.wakeBy(Date.now() + WAKE_DELAY_MS);
      return true;
    } catch (err) {
      logFailure('outbox_wake_failed', err, { room: this.name });
      return false;
    }
  }

  async onAlarm() {
    const now = Date.now();
    const sent = (await this.bookings()?.sendLeft(now)) ?? true;
    if (!parseCompetitiveRoomCode(this.name)) return this.keepOrClear(now, sent);
    const room = this.room; // apply room migrations on cold wake
    const db = this.env.LEDGER_DB;
    const log = (line: Record<string, string | number | null>) => console.error(JSON.stringify(line));
    const run = await runTransport(this.store, Date.now(),
      db ? ledgerSender(db, this.name, log) : undefined);
    room.table.outboxDrained(); // lifts an outbox_full halt once there is room again
    if (run.nextAlarmMs !== null) await this.wakeBy(run.nextAlarmMs);
  }

  /** The storage of a room nobody opened for SETUP_KEPT_MS is emptied. */
  private async keepOrClear(now: number, sent: boolean): Promise<void> {
    const used = [...this.getConnections()].length ? now : this.ctx.storage.kv.get<number>(USED_KEY) ?? 0;
    if (used + SETUP_KEPT_MS > now) await this.wakeBy(used + SETUP_KEPT_MS);
    else if (sent) await this.ctx.storage.deleteAll();
  }

  async onConnect(conn: Connection, ctx: ConnectionContext) {
    if (this.env.MatchDirectory && parseCompetitiveRoomCode(this.name) && !this.ctx.storage.kv.get(OPENED_KEY)) {
      conn.send(JSON.stringify({ type: 'error', code: 'ROOM_NOT_FOUND', message: 'Diesen Tisch gibt es nicht.' } satisfies ServerMessage));
      conn.close(CLOSE_CODES.policyViolation, 'not opened by the matchmaker');
      return;
    }
    // Regular names first (renew seated ones, lease a few), so the first bots a person sees can be regulars.
    // The socket opens only after onConnect resolves; a slow directory costs at most REGULARS_WAIT_MS.
    const room = this.room;
    await Promise.race([room.table.prepareRegulars().catch(err => logFailure('regulars_lease_failed', err, { room: this.name })), new Promise(r => setTimeout(r, REGULARS_WAIT_MS))]);
    return room.onConnect(conn, ctx);
  }

  onMessage(conn: Connection, message: string | ArrayBuffer | ArrayBufferView) {
    return this.room.onMessage(message, conn);
  }

  onClose(conn: Connection) {
    return this.room.onClose(conn);
  }

  onError(conn: Connection) {
    return this.room.onError(conn);
  }

  onRequest(req: Request) {
    return this.room.onRequest(req);
  }

  /* Outbox operations RPC. Only reachable through the token-guarded /ops/ route below. */

  async opsStatus() {
    this.prepare();
    return { ...opsStatus(this.store, Date.now()), alarmMs: await this.ctx.storage.getAlarm(),
      poolMismatch: poolMismatches(this.store, bracketOfCode(this.name)?.pool ?? null) };
  }

  async opsResume(expectedEventId: string): Promise<OpsResult> {
    this.prepare();
    const result = await checkedResume(this.store, this.name, expectedEventId, Date.now(),
      this.env.LEDGER_DB);
    if (!result.ok) return result;
    // The halt is gone. Without an alarm a quiet room would not deliver: say so, and let the operator wake again.
    if (!(await this.wakeTransport())) {
      return { ok: false, resumed: true, retryable: true, reason: `${result.reason}, but the alarm could not be set: wake again` };
    }
    return result;
  }

  async opsWake(): Promise<OpsResult> {
    this.prepare();
    if (!(await this.wakeTransport())) return { ok: false, retryable: true, reason: 'alarm could not be set' };
    return { ok: true, reason: 'alarm set' };
  }

  /* Friends RPC: the player window asks who sits here, a party brings its simulated friends along (socialHub.ts). */

  /** A room nobody opened stays closed: nobody sits there. */
  async whoIs(playerId: string): Promise<Seated | null> {
    return this.poker?.table.whoIs(playerId) ?? null;
  }

  /** Somebody signed in to this account sits here. */
  async seats(accountId: string): Promise<boolean> {
    return this.poker?.table.seats(accountId) ?? false;
  }

  /** This simulated player sits here or is about to. */
  async hosts(name: string): Promise<boolean> {
    return this.poker?.table.hosts(name) ?? false;
  }

  /** Somebody comes to watch this simulated player. */
  async expectRegular(name: string): Promise<void> {
    this.room.table.expectRegular(name);
  }

  async bringAlong(names: string[]): Promise<void> {
    await this.room.table.bringAlong(names);
  }

  async sendAway(names: string[]): Promise<void> {
    await this.poker?.table.sendAway(names);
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
        // The promise goes back to the table: only a confirmed report counts as delivered.
        report: (r) => {
          const sent = stub.report(code, r);
          this.ctx.waitUntil(sent.catch(err => logFailure('match_report_failed', err, { room: code })));
          return sent;
        },
      });
    }
    return table;
  }

  async mmHold(h: { reservationId: string; playerId: string; seatIndex: number; expiresAt: number }): Promise<boolean> {
    const ok = this.matchTable().matchHold(h);
    if (ok) this.ctx.storage.kv.put(OPENED_KEY, true);
    return ok;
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

const REGULARS_WAIT_MS = 400;
const SETUP_KEY = 'setup';
/** When somebody last opened the table. */
const USED_KEY = 'used';
/** Set by the matchmaker's first hold. A Competitive table pays RP, so nobody opens one among friends with an invented code. */
const OPENED_KEY = 'opened-by-matchmaker';
const SETUP_KEPT_MS = 30 * 24 * 3600 * 1000;

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const app = throughDoor(request);
    if (!app) return route(request, env, ctx, null);
    return app instanceof Response ? app : forApp(await route(app.request, env, ctx, app));
  },

  /** Every five minutes (`triggers` in wrangler.jsonc): evenings that begin soon, sign-ins of the app nobody finished. */
  async scheduled(event: ScheduledController, env: Env): Promise<void> {
    const db = env.LEDGER_DB;
    if (!db) return;
    await new EveningBook(db, pushBook(env, db)).remind(event.scheduledTime).catch((err: unknown) => logFailure('remind_failed', err));
    await forgetUnfinished(db, event.scheduledTime);
  },
} satisfies ExportedHandler<Env>;

/** `app`: the request came from the iOS app, through its door. */
async function route(request: Request, env: Env, ctx: ExecutionContext, app: AppCall | null): Promise<Response> {
  const url = new URL(request.url);
  const who = () => callerOf(request, env, app?.ticket ?? null);
  if (url.pathname.startsWith('/api/match/')) {
    // Matchmaking is only active once the MatchDirectory binding exists (needs an approved deploy).
    if (!env.MatchDirectory) return json({ error: 'MATCHMAKING_OFF' }, 404);
    // Only an account gets a chair at a Competitive table, so only an account may have one held.
    if (url.pathname === '/api/match/request' && accountsEnabled(env)) {
      const account = await who();
      if (account === ACCOUNT_UNREACHABLE) return json({ error: 'SERVER_ERROR' }, 503);
      if (!account) return json({ error: 'SIGNED_OUT' }, 401);
    }
    return env.MatchDirectory.get(env.MatchDirectory.idFromName('global')).fetch(request);
  }
  if (url.pathname.startsWith('/ops/')) return ops(request, url, env);
  const budget = budgetOf(request, url);
  const wait = budget && (await overBudget(request, env, budget));
  if (wait) return wait;
  // Accounts (Google / Discord sign-in): 404 ACCOUNTS_OFF until the ACCOUNTS var is "on" (needs migration 0008).
  if (url.pathname.startsWith('/api/account/')) return handleAccount(request, env, Date.now(), fetch, { deleted: (id) => forgetSocially(env, id), signedOut: (id) => signedOutSocially(env, id) }, !!app);
  if (url.pathname === '/api/challenges') return challenges(request, env, who);
  if (url.pathname === '/api/chips/refill') return handleRefill(request, env, who);
  const push = env.LEDGER_DB && pushBook(env, env.LEDGER_DB);
  if (url.pathname.startsWith('/api/hands/')) return handleHands(request, env.LEDGER_DB, who, (work) => ctx.waitUntil(work), push);
  if (/^\/api\/evenings(\/|$)/.test(url.pathname)) return handleEvenings(request, env.LEDGER_DB, who, Date.now(), push);
  if (url.pathname === '/api/push/app') return app ? handleAppPush(request, env, env.LEDGER_DB) : json({ error: 'NOT_FOUND' }, 404);
  if (url.pathname === '/api/push') return handlePush(request, env.LEDGER_DB, who);
  if (url.pathname.startsWith('/api/social/') || url.pathname === '/api/players/profile') {
    return handleSocial(request, env, who);
  }
  if (url.pathname === '/.well-known/apple-app-site-association') return siteAssociation(env);
  if (url.pathname.startsWith('/hand/')) return handPage(request, url, env.ASSETS, env.LEDGER_DB);
  if (url.pathname.startsWith('/abend/')) return eveningPage(request, url, env.ASSETS, env.LEDGER_DB);
  if (url.pathname.startsWith('/room/')) {
    return roomPage(request, url, env.ASSETS, async (code) => {
      const table = await getServerByName(env.Main as never, code) as unknown as Main;
      return (await table.fetch(new Request(new URL(`/parties/main/${code}`, url)))).json();
    });
  }
  const gate = async (r: Request, lobby: { className: string; name: string }) => {
    const passed = gateParty(r, lobby);
    if (passed instanceof Response) return passed;
    const account = passed.headers.get('Upgrade') ? await who() : null;
    if (account) passed.headers.set(ACCOUNT_HEADER, account);
    // Whoever brings a ticket means to be somebody: better no table than one as a stranger.
    else if (app?.ticket != null) return json({ error: 'BAD_TICKET' }, 401);
    if (!bringsRules(passed)) return passed;
    return (await overBudget(passed, env, 'tables')) ?? passed;
  };
  return (await routePartykitRequest(request, env, { onBeforeConnect: gate, onBeforeRequest: gate })) ?? env.ASSETS.fetch(request);
}

/** Id of the account that asks, by the session cookie or the ticket of the app: null for a guest, ACCOUNT_UNREACHABLE when the database does not say. */
async function callerOf(request: Request, env: Env, ticket: string | null): Promise<string | null> {
  if (!accountsEnabled(env)) return null;
  try {
    if (ticket !== null) return (await redeemTicket(env.LEDGER_DB, 'socket', ticket, Date.now()))?.account ?? null;
    return (await sessionAccount(request, new URL(request.url).protocol === 'https:', env.LEDGER_DB, Date.now()))?.id ?? null;
  } catch (err) {
    logFailure('session_not_read', err);
    return ACCOUNT_UNREACHABLE;
  }
}

/** GET /api/challenges -> RP and challenges of the signed-in account (`ChallengeProgress`); 401 for a guest. */
async function challenges(request: Request, env: Env, who: () => Promise<string | null>): Promise<Response> {
  if (!accountsEnabled(env)) return json({ error: 'ACCOUNTS_OFF' }, 404);
  if (request.method !== 'GET') return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
  const account = await who();
  if (account === ACCOUNT_UNREACHABLE) return json({ error: 'SERVER_ERROR' }, 503);
  if (!account) return json({ error: 'SIGNED_OUT' }, 401);
  try {
    return json(await new D1SeasonBook(env.LEDGER_DB).view(account, Date.now()));
  } catch (err) {
    logFailure('challenges_not_read', err);
    return json({ error: 'SERVER_ERROR' }, 503);
  }
}

/**
 * GET  /ops/outbox/<ROOM>                       -> outbox status of one competitive room (no payloads)
 * POST /ops/outbox/<ROOM> {"action":"resume","eventId":"…"} -> checked resume (see party/persistence/ops.ts)
 * POST /ops/outbox/<ROOM> {"action":"wake"}     -> set the transport alarm
 * Off unless the OPS_TOKEN secret exists (404, indistinguishable from an unknown path). Every call is logged
 * without the token. Put Cloudflare Access in front of /ops/ at deploy time as a second factor.
 */
async function ops(request: Request, url: URL, env: Env): Promise<Response> {
  if (!env.OPS_TOKEN) return new Response('Not found', { status: 404 });
  const room = /^\/ops\/outbox\/([A-Za-z0-9-]{1,64})$/.exec(url.pathname)?.[1]?.toUpperCase() ?? null;
  const auth = request.headers.get('Authorization');
  const ok = tokenMatches(auth?.startsWith('Bearer ') ? auth.slice(7) : null, env.OPS_TOKEN);
  const log = (fields: Record<string, unknown>) =>
    console.log(JSON.stringify({ evt: 'ops', method: request.method, room, ...fields }));
  if (!ok) { log({ result: 'unauthorized' }); return json({ error: 'UNAUTHORIZED' }, 401); }
  if (!room || !parseCompetitiveRoomCode(room)) { log({ result: 'bad room' }); return json({ error: 'BAD_ROOM' }, 400); }
  const stub = await getServerByName(env.Main as never, room) as unknown as Main;
  if (request.method === 'GET') {
    const status = await stub.opsStatus();
    log({ result: 'status', pending: status.pending, halted: status.halted.length });
    return json(status);
  }
  if (request.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
  const body = ((await readJson(request.body, 4096)) ?? {}) as { action?: unknown; eventId?: unknown };
  let result: OpsResult;
  if (body.action === 'resume' && typeof body.eventId === 'string' && body.eventId.length <= 200) {
    result = await stub.opsResume(body.eventId);
  } else if (body.action === 'wake') {
    result = await stub.opsWake();
  } else {
    log({ result: 'bad request' });
    return json({ error: 'BAD_REQUEST' }, 400);
  }
  log({ action: body.action, eventId: typeof body.eventId === 'string' ? body.eventId : null, ok: result.ok,
    resumed: result.resumed ?? null, reason: result.reason });
  return json(result, result.ok ? 200 : result.retryable ? 503 : 409);
}
