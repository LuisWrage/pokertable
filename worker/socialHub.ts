/**
 * Friends and parties as one Durable Object ("global"): who is around right now, invitations, and what changes on the
 * screens of everybody else. The list of friends itself is in D1 (friendBook.ts), the rules of a party are in
 * party/social/parties.ts, and simulated players come from the match directory, which knows where each of them sits.
 *
 * Reached only through the worker (social.ts), which names the signed-in account in ACCOUNT_HEADER. The open pages hold
 * one hibernating socket each: somebody is online while one of theirs is open.
 */
import { DurableObject } from 'cloudflare:workers';
import { getServerByName } from 'partyserver';
import { ACCOUNT_HEADER, json, readJson } from '../party/http';
import { between } from '../party/botProfile';
import { answersInviteAt, YES_SHARE } from '../party/social/persona';
import { AWAY_MS, CALL_MS, Parties, type Joiner, type PartyRecord } from '../party/social/parties';
import { playsAt, splitInviteCode } from '../shared/utils/tableCodes';
import { leagueAt } from '../shared/competitive/seasonLeaderboard';
import { SOCIAL_CLOSED, type Friend, type Plays, type Presence, type SocialHello, type SocialPush, type SocialState } from '../shared/social/types';
import type { AppPushEnv } from './apns';
import { FriendBook, keyOfPerson, type FriendRow } from './friendBook';
import type { Main } from './index';
import { logFailure } from './logFailure';
import type { MatchDirectory } from './matchDirectory';
import { pushBook } from './push';
import { findPlayer, readRef, type PlayersEnv } from './players';

export interface HubEnv extends PlayersEnv, AppPushEnv {
  MatchDirectory: DurableObjectNamespace<MatchDirectory>;
}

const MAX_BODY_BYTES = 2048;
const MAX_SOCKETS = 8;
/** A page answers every half minute. One that has been silent for so long is a device that lost its connection. */
const SILENT_MS = AWAY_MS;
/** People come and go, simulated players sit down and get up: look at least so often while somebody watches. */
const REFRESH_MS = 45_000;
/** Friends hear at most so often that somebody came, sat down or went. */
const TELL_MS = 3_000;
const PER_HOUR = { ask: 20, invite: 60, watch: 60 } as const;
const HOUR_MS = 3_600_000;
/** After a no they have no time for so many minutes. */
const BUSY_MINUTES = [5, 11] as const;
/** Tables a party can go to. Competitive never seats friends together. */
const PARTY_TABLE = /^(CLUB-[A-Z0-9]{5}(-[A-Z0-9]{6})?|CASUAL-[A-Z0-9]{8})$/;
/** The object sleeps between two messages: whatever has to last is stored. */
const PARTIES_KEY = 'parties';
const BUSY_KEY = 'busy';
const ASKS_KEY = 'asks';

/** `table`: where the player sits, as the page says. `sitsAt` knows whether it is true. */
interface Page { account: string; place: SocialHello['place']; table?: string }
interface Whereabouts { presence: Presence; plays: Plays | null }

const NOWHERE: Whereabouts = { presence: 'offline', plays: null };
/** Codes of tables, as `SocialHello` may name them. */
const TABLE_CODE = /^[A-Z0-9-]{4,24}$/;

const roomOf = (table: string) => splitInviteCode(table).roomCode;
const refused = (code: string, status = 409) => json({ error: code }, status);

export class SocialHub extends DurableObject<HubEnv> {
  private readonly friends: FriendBook;
  private readonly parties: Parties;
  /** `<account>|<key of a friend>`: until when they have no time. */
  private readonly busy: Map<string, number>;
  /** `<what>|<account>`: when the account asked or invited somebody lately. */
  private readonly asks: Map<string, number[]>;
  /** Requests of one account are carried out one after another: the next one sees what the last one changed. */
  private readonly turns = new Map<string, Promise<unknown>>();
  /** When the friends of an account last heard about it, and which of them still have to. */
  private readonly told = new Map<string, number>();
  private readonly untold = new Set<string>();
  private refreshedAt = 0;
  /** What the open pages of an account show, to send only what changed. */
  private readonly shown = new Map<string, string>();
  private readonly shownParty = new Map<string, string>();

  constructor(ctx: DurableObjectState, env: HubEnv) {
    super(ctx, env);
    this.friends = new FriendBook(env.LEDGER_DB);
    this.parties = new Parties(ctx.storage.kv.get<PartyRecord[]>(PARTIES_KEY) ?? []);
    this.busy = new Map(ctx.storage.kv.get<Array<[string, number]>>(BUSY_KEY));
    this.asks = new Map(ctx.storage.kv.get<Array<[string, number[]]>>(ASKS_KEY));
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  private get directory() {
    return this.env.MatchDirectory.get(this.env.MatchDirectory.idFromName('global'));
  }

  private async room(table: string): Promise<Main> {
    return (await getServerByName(this.env.Main as never, roomOf(table))) as unknown as Main;
  }

  /* ------------------------------------------ who is around ------------------------------------------ */

  /** The open pages, of one account or of everybody. One that is closing does not count any more. */
  private pages(account?: string): WebSocket[] {
    return this.ctx.getWebSockets(account).filter((ws) => ws.readyState === WebSocket.OPEN);
  }

  private whereIs(account: string): Whereabouts {
    const pages = this.pages(account).map((ws) => ws.deserializeAttachment() as Page);
    if (!pages.length) return NOWHERE;
    if (!pages.some((p) => p.place === 'table')) return { presence: 'online', plays: null };
    const tables = pages.map((p) => p.table && playsAt(p.table));
    return { presence: 'table', plays: tables.includes('open') ? 'open' : tables.includes('ranked') ? 'ranked' : null };
  }

  private presenceOf(account: string): Presence {
    return this.whereIs(account).presence;
  }

  private online(): string[] {
    return [...new Set(this.pages().map((ws) => (ws.deserializeAttachment() as Page).account))];
  }

  private async stateFor(account: string, now: number): Promise<SocialState> {
    return (await this.statesFor([account], now)).get(account)!;
  }

  /** One read of the lists and one question to the directory, however many accounts these are. */
  private async statesFor(accounts: readonly string[], now: number): Promise<Map<string, SocialState>> {
    const lists = await this.friends.lists(accounts, now);
    const simulated = [...new Set([...lists.values()].flat().flatMap((r) => (r.state === 'friend' && r.person.kind === 'simulated' ? [r.person.name] : [])))];
    const where = new Map<string, Whereabouts>(simulated.length ? (await this.directory.whereabouts(simulated)).map((w, i) => [simulated[i], w]) : []);
    return new Map(accounts.map((account) => [account, this.stateOf(account, lists.get(account) ?? [], where, now)]));
  }

  private stateOf(account: string, rows: readonly FriendRow[], where: ReadonlyMap<string, Whereabouts>, now: number): SocialState {
    const party = this.parties.of(account);
    const short = (r: FriendRow) => ({ id: r.id, name: r.person.name, rp: r.rp, league: leagueAt(r.rp, now) });
    const friend = (r: FriendRow): Friend => {
      const key = keyOfPerson(r.person);
      const { presence, plays } = r.person.kind === 'account' ? this.whereIs(r.person.id) : where.get(r.person.name) ?? NOWHERE;
      return {
        ...short(r),
        presence,
        plays,
        busy: (this.busy.get(`${account}|${key}`) ?? 0) > now,
        inParty: party?.members.some((m) => m.key === key) ?? false,
      };
    };
    return {
      friends: rows.filter((r) => r.state === 'friend').map(friend),
      requests: rows.filter((r) => r.state === 'received').map(short),
      asked: rows.filter((r) => r.state === 'sent').map(short),
      party: this.parties.viewFor(account),
      invites: this.parties.invitesFor(account),
    };
  }

  /* ---------------------------------------------- pages ---------------------------------------------- */

  private send(account: string, message: SocialPush): void {
    for (const ws of this.pages(account)) {
      try {
        ws.send(JSON.stringify(message));
      } catch { /* the socket is closing */ }
    }
  }

  private async push(accounts: Iterable<string>, now: number): Promise<void> {
    const watching = [...new Set(accounts)].filter((a) => this.pages(a).length);
    if (!watching.length) return;
    for (const [account, state] of await this.statesFor(watching, now)) {
      const text = JSON.stringify(state);
      if (this.shown.get(account) === text) continue;
      this.remember(account, text);
      this.send(account, { type: 'state', state });
    }
  }

  private remember(account: string, text: string): void {
    this.shown.set(account, text);
    this.shownParty.set(account, this.partyText(account));
  }

  private partyText(account: string): string {
    return JSON.stringify([this.parties.viewFor(account), this.parties.invitesFor(account)]);
  }

  /**
   * Friends among the people who have a page open: their lists show this account. Somebody who comes and goes all the
   * time is told about at the next alarm, not every time.
   */
  private async tellFriendsOf(account: string, now: number): Promise<void> {
    if (now - (this.told.get(account) ?? 0) < TELL_MS) {
      this.untold.add(account);
      return this.arm(now);
    }
    this.told.set(account, now);
    this.untold.delete(account);
    const rows = await this.friends.list(account, now);
    await this.push(rows.flatMap((r) => (r.person.kind === 'account' && r.state === 'friend' ? [r.person.id] : [])), now);
  }

  private async open(account: string): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    const now = Date.now();
    const state = await this.stateFor(account, now); // first: without a database there is no page to accept
    const before = this.presenceOf(account);
    const pages = this.pages(account);
    for (const old of pages.slice(0, Math.max(0, pages.length - MAX_SOCKETS + 1))) old.close(SOCIAL_CLOSED.madeRoom, 'made room');
    this.ctx.acceptWebSocket(server, [account]);
    server.serializeAttachment({ account, place: 'lobby' } satisfies Page);
    this.remember(account, JSON.stringify(state));
    server.send(JSON.stringify({ type: 'state', state } satisfies SocialPush));
    if (before === 'offline') await this.tellFriendsOf(account, now);
    await this.arm(now);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    let hello: Partial<SocialHello> | null = null;
    try {
      hello = typeof message === 'string' && message.length < 200 ? (JSON.parse(message) as Partial<SocialHello> | null) : null;
    } catch { /* not ours */ }
    if (hello?.type !== 'place' || (hello.place !== 'lobby' && hello.place !== 'table')) return;
    const page = ws.deserializeAttachment() as Page;
    const before = this.whereIs(page.account);
    const table = hello.place === 'table' && typeof hello.table === 'string' && TABLE_CODE.test(hello.table) ? hello.table : undefined;
    ws.serializeAttachment({ account: page.account, place: hello.place, ...(table ? { table } : {}) } satisfies Page);
    const after = this.whereIs(page.account);
    if (after.presence !== before.presence || after.plays !== before.plays) await this.tellFriendsOf(page.account, Date.now());
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const { account } = ws.deserializeAttachment() as Page;
    const now = Date.now();
    if (!this.pages(account).length) {
      this.shown.delete(account);
      this.shownParty.delete(account);
    }
    await this.tellFriendsOf(account, now);
    await this.arm(now);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  /* --------------------------------------------- requests -------------------------------------------- */

  async fetch(request: Request): Promise<Response> {
    const account = request.headers.get(ACCOUNT_HEADER);
    if (!account) return refused('SIGNED_OUT', 401);
    const route = new URL(request.url).pathname.slice('/api/social/'.length);
    if (route === 'live') return this.open(account);
    const now = Date.now();
    if (request.method === 'GET') return route === 'state' ? json({ state: await this.stateFor(account, now) }) : refused('NOT_FOUND', 404);
    const body = await readJson(request.body, MAX_BODY_BYTES);
    if (!body || typeof body !== 'object') return refused('BAD_REQUEST', 400);
    return this.inTurn(account, async () => {
      const answer = await this.act(route, account, body as Record<string, unknown>, now);
      if (answer instanceof Response) return answer;
      await this.settle(now);
      await this.push([account, ...answer], now);
      return json({ state: await this.stateFor(account, now) });
    });
  }

  private inTurn<T>(account: string, step: () => Promise<T>): Promise<T> {
    const run = (this.turns.get(account) ?? Promise.resolve()).then(step, step);
    this.turns.set(account, run);
    const done = () => { if (this.turns.get(account) === run) this.turns.delete(account); };
    run.then(done, done);
    return run;
  }

  /** False: too much of this in the last hour. */
  private charge(what: keyof typeof PER_HOUR, account: string, now: number): boolean {
    for (const [key, times] of this.asks) if (times.at(-1)! <= now - HOUR_MS) this.asks.delete(key);
    const key = `${what}|${account}`;
    const recent = (this.asks.get(key) ?? []).filter((t) => t > now - HOUR_MS);
    if (recent.length >= PER_HOUR[what]) return false;
    this.asks.set(key, [...recent, now]);
    this.ctx.storage.kv.put(ASKS_KEY, [...this.asks]);
    return true;
  }

  /** A party goes only where its leader sits: a code alone opens no table, least of all one with a password. */
  private async sitsAt(table: string, account: string): Promise<boolean> {
    return (await this.room(table)).seats(account);
  }

  /** Returns everybody whose list of friends changed, or why it did not work. */
  private async act(route: string, account: string, body: Record<string, unknown>, now: number): Promise<string[] | Response> {
    const id = typeof body.id === 'string' ? body.id : '';
    const yes = body.yes === true;
    switch (route) {
      case 'friends/request': return this.ask(account, body.ref, now);
      case 'friends/answer': {
        if (yes && (await this.friends.isFull(account))) return refused('FULL');
        const other = await this.friends.answer(account, id, yes, now);
        if (!other) return refused('GONE');
        this.send(other, { type: 'note', note: { kind: yes ? 'friend-yes' : 'friend-no', name: await this.nameOf(account) } });
        return [other];
      }
      case 'friends/remove': {
        const other = await this.friends.remove(account, id);
        return other ? [other] : [];
      }
      case 'friends/watch': return this.watch(account, id, now);
      case 'party/invite': return this.invite(account, id, body.table, body.duel === true, now);
      case 'party/answer': return this.parties.answer(account, id, yes, now) ? [] : refused('GONE');
      case 'party/leave': this.parties.leave(account); return [];
      case 'party/drop': return this.parties.drop(account, id) ? [] : refused('GONE');
      case 'party/go':
        if (typeof body.table !== 'string' || !PARTY_TABLE.test(body.table)) return refused('BAD_REQUEST', 400);
        if (!(await this.sitsAt(body.table, account))) return refused('NOT_THERE');
        return this.parties.go(account, body.table) ? [] : refused('NOT_LEADER');
      default: return refused('NOT_FOUND', 404);
    }
  }

  private async nameOf(account: string): Promise<string> {
    const row = await this.env.LEDGER_DB.prepare('SELECT display_name AS name FROM players WHERE id = ?1').bind(account).first<{ name: string }>();
    return row?.name ?? 'Spieler';
  }

  private async ask(account: string, raw: unknown, now: number): Promise<string[] | Response> {
    const ref = readRef(raw);
    if (!ref || ref === 'me') return refused('BAD_REQUEST', 400);
    if (!this.charge('ask', account, now)) return refused('RATE_LIMITED', 429);
    const found = await findPlayer(this.env, ref, account, now);
    if (!found?.person) return refused('NOBODY');
    const result = await this.friends.ask(account, found.person, 'table' in ref, now);
    if (result === 'full' || result === 'refused' || result === 'yourself') return refused(result.toUpperCase());
    if (found.person.kind !== 'account') return [];
    if (result === 'friend') this.send(found.person.id, { type: 'note', note: { kind: 'friend-yes', name: await this.nameOf(account) } });
    return [found.person.id];
  }

  /**
   * The table a friend sits at, for somebody who wants to look on. Only the code: no key of an invitation, and a table
   * with a password still asks for it.
   */
  private async watch(account: string, id: string, now: number): Promise<Response> {
    const person = (await this.friends.list(account, now)).find((r) => r.id === id && r.state === 'friend')?.person;
    if (!person) return refused('GONE');
    if (!this.charge('watch', account, now)) return refused('RATE_LIMITED', 429);
    const table = person.kind === 'account' ? await this.tableOf(person.id) : await this.roundWith(person.name);
    return table ? json({ state: await this.stateFor(account, now), table }) : refused('NOT_PLAYING');
  }

  private async tableOf(account: string): Promise<string | null> {
    const tables = new Set(this.pages(account).flatMap((ws) => (ws.deserializeAttachment() as Page).table ?? []));
    for (const table of tables) if (playsAt(table) && (await this.sitsAt(table, account))) return table;
    return null;
  }

  /** The public round a simulated player sits in. One who plays without a room of ours gets a chair in a new one. */
  private async roundWith(name: string): Promise<string | null> {
    const [{ holder, plays }] = await this.directory.whereabouts([name]);
    if (!plays) return null;
    if (holder && (await (await this.room(holder)).hosts(name))) return holder;
    const round = await this.directory.openRound(name, holder);
    if (round) await (await this.room(round)).expectRegular(name);
    return round;
  }

  private async invite(account: string, id: string, table: unknown, duel: boolean, now: number): Promise<string[] | Response> {
    if (table !== undefined && (typeof table !== 'string' || !PARTY_TABLE.test(table))) return refused('BAD_REQUEST', 400);
    if (typeof table === 'string' && !(await this.sitsAt(table, account))) return refused('NOT_THERE');
    const row = (await this.friends.list(account, now)).find((r) => r.id === id && r.state === 'friend');
    if (!row) return refused('GONE');
    const { person } = row;
    const who: Joiner = { key: keyOfPerson(person), name: person.name, simulated: person.kind === 'simulated' };
    if ((this.busy.get(`${account}|${who.key}`) ?? 0) > now) return refused('BUSY');
    const from: Joiner = { key: account, name: await this.nameOf(account), simulated: false };
    const party = this.parties.idFor(account);
    if (this.parties.of(account)?.members.some((m) => m.key === who.key)) return [];
    if (!this.charge('invite', account, now)) return refused('RATE_LIMITED', 429);
    const presence = who.simulated ? (await this.directory.whereabouts([who.name]))[0].presence : this.presenceOf(who.key);
    // Whoever is not on the site is called, and the answer to the one who invites is the same for everybody, heard or not.
    const called = presence === 'offline';
    // Simulated or not: whoever sits in a round is not free.
    if (!called && (who.simulated ? !(await this.directory.holdForParty(party, who.name)) : presence !== 'online')) return refused('AWAY');
    const answer = who.simulated && !called ? { at: Math.round(answersInviteAt(now, Math.random)), yes: Math.random() < YES_SHARE } : undefined;
    const result = this.parties.invite(from, who, now, { answer, id: party, duel, ...(called ? { patience: CALL_MS } : {}) });
    if (result !== 'asked') {
      if (answer) await this.directory.releaseRegulars(party, [who.name]);
      return result === 'full' ? refused('FULL') : [];
    }
    if (called && !who.simulated) {
      this.ctx.waitUntil(pushBook(this.env, this.env.LEDGER_DB).tell([`a:${who.key}`], 'invites', {
        title: duel ? `${from.name} fordert dich heraus` : `${from.name} lädt dich ein`,
        body: duel ? 'Eins gegen eins, an einem eigenen Tisch.' : 'Komm mit an den Tisch.',
        path: '/', tag: `invite-${account}`,
      }, CALL_MS / 1000, now));
    }
    if (typeof table === 'string') this.parties.go(account, table);
    return [];
  }

  /** RPC from the worker: the account is deleted, its rows are gone already. */
  async forget(account: string): Promise<void> {
    this.parties.forget(account);
    for (const key of this.asks.keys()) if (key.endsWith(`|${account}`)) this.asks.delete(key);
    for (const key of this.busy.keys()) if (key.split('|').includes(account)) this.busy.delete(key);
    this.ctx.storage.kv.put(ASKS_KEY, [...this.asks]);
    for (const ws of this.pages(account)) ws.close(SOCIAL_CLOSED.gone, 'account deleted');
    const now = Date.now();
    await this.settle(now);
    await this.push(this.online(), now);
  }

  /**
   * RPC from the worker: somebody signed out. Every page of the account comes back by itself while its own sign-in still
   * counts; the ones without one are turned away at the door.
   */
  async signedOut(account: string): Promise<void> {
    for (const ws of this.pages(account)) ws.close(SOCIAL_CLOSED.askAgain, 'signed out somewhere');
  }

  /* ------------------------------------------ what comes of it ----------------------------------------- */

  /** Keeps the parties, sends simulated players where they have to go and shows everybody what changed. */
  private async settle(now: number): Promise<void> {
    const { notes, refused: declined, left, goes } = this.parties.drain();
    this.ctx.storage.kv.put(PARTIES_KEY, this.parties.records());
    for (const { by, to } of declined) this.busy.set(`${to}|${by}`, now + between(BUSY_MINUTES, Math.random) * 60_000);
    for (const [key, until] of this.busy) if (until <= now) this.busy.delete(key);
    this.ctx.storage.kv.put(BUSY_KEY, [...this.busy]);
    for (const { to, note } of notes) this.send(to, { type: 'note', note });
    const failed = (evt: string) => (err: unknown) => logFailure(evt, err);
    await Promise.all([
      ...left.map(async ({ party, name, table }) => {
        if (table) await (await this.room(table)).sendAway([name]);
        else await this.directory.releaseRegulars(party, [name]);
      }),
      ...goes.map(async ({ party, name, from, to }) => {
        // Held by the new table before the old one lets go: never free in between.
        if (!(await this.directory.handOver(name, from ? roomOf(from) : party, roomOf(to)))) return;
        if (from) await (await this.room(from)).sendAway([name]);
        await (await this.room(to)).bringAlong([name]);
      }),
    ].map((step) => step.catch(failed('party_step_failed'))));
    await this.push(this.online().filter((a) => this.shownParty.get(a) !== this.partyText(a)), now);
    await this.arm(now);
  }

  /** Everything that happens by itself: answers, invitations that run out, simulated players who get up. */
  async alarm(): Promise<void> {
    const now = Date.now();
    this.dropSilent(now);
    const online = this.online();
    const answers = await this.friends.answered(online, now);
    for (const { to, name, yes } of answers) this.send(to, { type: 'note', note: { kind: yes ? 'friend-yes' : 'friend-no', name } });
    const simulated = this.parties.records().flatMap((p) => p.members.filter((m) => m.simulated && !m.asked).map((m) => ({ party: p, name: m.name })));
    const seated = simulated.filter(({ party }) => party.table).map((s) => ({ name: s.name, table: s.party.table! }));
    const holders = seated.length ? await this.directory.whereabouts(seated.map((s) => s.name)) : [];
    const gone = new Set(seated.filter((s, i) => holders[i].holder !== roomOf(s.table)).map((s) => `${s.table}|${s.name}`));
    for (const p of this.parties.records()) {
      const names = p.members.flatMap((m) => (m.simulated && (m.asked ? m.asked.yes !== undefined : !p.table) ? [m.name] : []));
      if (names.length) await this.directory.renewRegulars(p.id, names);
    }
    // Only who was looked up is judged: somebody sent to a table meanwhile is on the way.
    this.parties.tick(now, (key) => this.presenceOf(key) !== 'offline', (name, table) => !gone.has(`${table}|${name}`));
    await this.settle(now);
    for (const account of [...this.untold]) if (now - (this.told.get(account) ?? 0) >= TELL_MS) await this.tellFriendsOf(account, now);
    for (const [account, at] of this.told) if (now - at >= TELL_MS && !this.untold.has(account)) this.told.delete(account);
    const refresh = now - this.refreshedAt >= REFRESH_MS;
    if (refresh) this.refreshedAt = now;
    await this.push(refresh ? online : answers.map((a) => a.to), now);
    await this.arm(now);
  }

  /** A phone that fell asleep says no goodbye. */
  private dropSilent(now: number): void {
    for (const ws of this.pages()) {
      const heard = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime();
      if (heard !== undefined && now - heard > SILENT_MS) ws.close(SOCIAL_CLOSED.askAgain, 'silent');
    }
  }

  /** Sets the alarm for whatever comes next. One that is due earlier stays: otherwise busy hours would push it on for ever. */
  private async arm(now: number): Promise<void> {
    const online = this.online();
    const times = [
      this.parties.nextAt(),
      await this.friends.nextAnswerAt(online),
      this.untold.size ? now + TELL_MS : null,
      online.length || this.parties.records().length ? Math.max(now, this.refreshedAt) + REFRESH_MS : null,
    ].filter((t): t is number => t !== null);
    if (!times.length) return this.ctx.storage.deleteAlarm();
    const at = Math.max(now + 250, Math.min(...times));
    const set = await this.ctx.storage.getAlarm();
    if (set === null || set > at) await this.ctx.storage.setAlarm(at);
  }
}
