import { CasualPool, type CasualReport } from '../party/matchmaking/casualPool';
/**
 * Matchmaking directory as one Durable Object. Bound in wrangler.jsonc (migration v2) since Luis's go on
 * 2026-12-17. Without the binding the worker answers 404 on /api/match/* and the lobby falls back to its old
 * behaviour (a fresh competitive room code per session).
 *
 * One instance named "global" serializes every seat decision (the pure Matchmaker queues its own work). It talks to
 * rooms only through Durable Object RPC on the Main class (mmHold, mmRelease, mmFill, mmReleaseSim, mmFreeSeats), which
 * is not reachable from the internet. State is in memory: after an eviction the rooms re-register with their next
 * report, and holds still valid inside a room keep their chair (the room refuses a second hold).
 */
import { MatchRateLimit } from '../party/matchmaking/rateLimit';
import { RegularLeases, type LeaseSnapshot } from '../party/matchmaking/regularLeases';
import { ROSTER } from '../party/botNames';
import { presenceOf, rankPointsOf } from '../party/social/persona';
import type { Presence } from '../src/social/types';
import { getTier } from '../src/competitive/tiers';
import { json, readJson } from '../party/http';
import type { SqlStorageLike } from '../party/persistence/outbox';
import { DurableObject } from 'cloudflare:workers';
import { getServerByName } from 'partyserver';
import { Matchmaker, type Bracket, type Pool, type RoomPort, type RoomReport } from '../party/matchmaking/matchmaker';
import { isTierId, type TierId } from '../src/competitive/tiers';
import { bracketOfCode as roomBracketOfCode } from '../party/roomConfig';
import type { Main } from './index';

export interface MatchEnv {
  Main: DurableObjectNamespace<Main>;
  MatchDirectory?: DurableObjectNamespace<MatchDirectory>;
}

const MAX_BODY_BYTES = 4096;
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/** `COMP-<TIER>-M<P|R><6>`: the tier stays parseable by the existing room config, the pool sits in the code. */
export function matchRoomCode(b: Bracket): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let out = `COMP-${b.tierId.toUpperCase()}-M${b.pool === 'ranked' ? 'R' : 'P'}`;
  for (const x of bytes) out += CODE_ALPHABET[x % CODE_ALPHABET.length];
  return out;
}

export function bracketOfCode(code: string): Bracket | null {
  return roomBracketOfCode(code);
}

const isParty = (holder: string) => holder.startsWith('PARTY-');

export class MatchDirectory extends DurableObject<MatchEnv> {
  private readonly casual = new CasualPool(Date.now, () => 'CASUAL-' + crypto.randomUUID().slice(0,8).toUpperCase());

  async casualReport(code: string, report: CasualReport) {
    this.casual.report(code, report);
  }

  /* Names of simulated players (luis, 2026-12-18): each one is held by one room or party at a time. Persisted, so a
     restart of this object does not hand out a name that still sits at a table. */
  private leases: RegularLeases | null = null;

  private async regularLeases(): Promise<RegularLeases> {
    this.leases ??= new RegularLeases(ROSTER, (await this.ctx.storage.get<LeaseSnapshot>('regular-leases')) ?? {});
    return this.leases;
  }

  private async saveLeases(l: RegularLeases): Promise<void> {
    await this.ctx.storage.put('regular-leases', l.snapshot());
  }

  /**
   * Only who is around sits down somewhere, those first whom their friends see at a table anyway. At a Competitive table
   * they also need the RP it takes.
   */
  async leaseRegulars(room: string, count: number, exclude: string[]): Promise<string[]> {
    const l = await this.regularLeases();
    const now = Date.now();
    const bracket = bracketOfCode(room);
    const unlock = bracket ? getTier(bracket.tierId).unlockRp : 0;
    const names = l.lease(room, count, exclude, now, Math.random, (name) => {
      const at = presenceOf(name, now);
      if (at === 'offline' || (unlock && (rankPointsOf(name, now) ?? 0) < unlock)) return null;
      return at === 'table' ? 0 : 1;
    });
    if (names.length) await this.saveLeases(l);
    return names;
  }

  async renewRegulars(room: string, names: string[]): Promise<string[]> {
    const l = await this.regularLeases();
    const kept = l.renew(room, names, Date.now());
    await this.saveLeases(l);
    return kept;
  }

  async releaseRegulars(room: string, names: string[]): Promise<void> {
    const l = await this.regularLeases();
    l.release(room, names);
    await this.saveLeases(l);
  }

  /** Where simulated players are. Whoever sits in one of our rooms is at a table, whatever their day looks like. */
  async whereabouts(names: string[]): Promise<Array<{ presence: Presence; holder: string | null }>> {
    const l = await this.regularLeases();
    const now = Date.now();
    return names.map((name) => {
      const holder = l.holder(name, now);
      return { holder, presence: holder ? (isParty(holder) ? 'online' : 'table') : presenceOf(name, now) };
    });
  }

  /** Somebody is invited: nobody else gets them meanwhile. False: they are not free. */
  async holdForParty(party: string, name: string): Promise<boolean> {
    const [at] = await this.whereabouts([name]);
    if (at!.holder || at!.presence !== 'online') return false;
    return (await this.renewRegulars(party, [name])).length > 0;
  }

  async handOver(name: string, from: string, to: string): Promise<boolean> {
    const l = await this.regularLeases();
    const done = l.handOver(name, from, to, Date.now());
    if (done) await this.saveLeases(l);
    return done;
  }

  private readonly mm: Matchmaker;
  private readonly budget: MatchRateLimit;

  constructor(ctx: DurableObjectState, env: MatchEnv) {
    super(ctx, env);
    this.budget = new MatchRateLimit(ctx.storage.sql as unknown as SqlStorageLike);
    const room = (code: string) => getServerByName(env.Main, code);
    const port: RoomPort = {
      hold: async (code, h) => (await room(code)).mmHold(h),
      release: async (code, id) => (await room(code)).mmRelease(id),
      fill: async (code, count) => (await room(code)).mmFill(count),
      releaseSim: async (code) => (await room(code)).mmReleaseSim(),
      freeSeats: async (code) => (await room(code)).mmFreeSeats(),
    };
    this.mm = new Matchmaker(port, () => Date.now(), Math.random, matchRoomCode);
  }

  private async arm(): Promise<void> {
    const due = Math.min(this.mm.nextDueAt() ?? Infinity, this.budget.nextExpiry() ?? Infinity);
    if (Number.isFinite(due)) await this.ctx.storage.setAlarm(Math.max(Date.now() + 250, due));
  }

  async alarm(): Promise<void> {
    this.budget.sweep(Date.now());
    await this.mm.tick();
    await this.arm();
  }

  /** RPC from a room. */
  async report(roomCode: string, r: RoomReport): Promise<void> {
    await this.mm.report(roomCode, r, bracketOfCode(roomCode) ?? undefined);
    await this.arm();
  }

  async confirmed(roomCode: string, reservationId: string): Promise<void> {
    await this.mm.confirm(roomCode, reservationId);
    await this.arm();
  }

  /** RPC from the worker: somebody opens a table with rules of its own. Seconds to wait, 0 when it may open. */
  async chargeTable(address: string): Promise<number> {
    const wait = this.budget.chargeTable(address, Date.now());
    this.ctx.waitUntil(this.arm());
    return wait;
  }

  /** Public HTTP API, routed by the worker from /api/match/*. */
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const blocked = (seconds: number) => json({ error: 'RATE_LIMITED' }, 429, { 'Retry-After': String(seconds) });
    const retry = this.budget.charge(req.headers, Date.now());
    if (retry) return blocked(retry);
    this.ctx.waitUntil(this.arm());
    const bracket = (pool: unknown, tier: unknown): Bracket | null =>
      (pool === 'practice' || pool === 'ranked') && typeof tier === 'string' && isTierId(tier) ? { pool: pool as Pool, tierId: tier as TierId } : null;

    if (req.method === 'GET' && url.pathname.endsWith('/list')) {
      const b = bracket(url.searchParams.get('pool'), url.searchParams.get('tier'));
      return b ? json(await this.mm.list(b)) : json({ error: 'BAD_REQUEST' }, 400);
    }
    if (req.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
    const parsed = await readJson(req.body, MAX_BODY_BYTES);
    if (!parsed || typeof parsed !== 'object') return json({ error: 'BAD_REQUEST' }, 400);
    const body = parsed as Record<string, unknown>;
    if (url.pathname === '/api/match/watch') {
      const roomCode = this.casual.pick(typeof body.exclude === 'string' ? body.exclude : undefined);
      return roomCode ? json({ roomCode }) : json({ error: 'POOL_FULL' }, 503);
    }
    const playerId = typeof body.playerId === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(body.playerId) ? body.playerId : null;
    if (!playerId) return json({ error: 'BAD_REQUEST' }, 400);
    if (url.pathname.endsWith('/cancel')) {
      await this.mm.cancel(playerId);
      return json({ ok: true });
    }
    if (url.pathname.endsWith('/request')) {
      const b = bracket(body.pool, body.tier);
      const rating = typeof body.rating === 'number' && Number.isFinite(body.rating) ? Math.max(0, Math.min(10_000, body.rating)) : null;
      const preference = body.preference === 'fresh' ? 'fresh' : 'existing';
      if (!b || rating === null) return json({ error: 'BAD_REQUEST' }, 400);
      const wait = this.budget.charge(req.headers, Date.now(), playerId);
      if (wait) return blocked(wait);
      const result = await this.mm.request({ playerId, bracket: b, rating, preference });
      await this.arm();
      return json(result);
    }
    return json({ error: 'NOT_FOUND' }, 404);
  }
}
