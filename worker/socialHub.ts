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
import { Parties, type Joiner, type PartyRecord } from '../party/social/parties';
import { splitInviteCode } from '../src/hooks/useRoute';
import { leagueAt } from '../src/competitive/seasonLeaderboard';
import type { Friend, Presence, SocialHello, SocialPush, SocialState } from '../src/social/types';
import { FriendBook, keyOfPerson, type FriendRow } from './friendBook';
import type { Main } from './index';
import { logFailure } from './logFailure';
import type { MatchDirectory } from './matchDirectory';
import { findPlayer, readRef, type PlayersEnv } from './players';

export interface HubEnv extends PlayersEnv {
  MatchDirectory: DurableObjectNamespace<MatchDirectory>;
}

const MAX_BODY_BYTES = 2048;
const MAX_SOCKETS = 8;
/** People come and go, simulated players sit down and get up: look at least so often while somebody watches. */
const REFRESH_MS = 45_000;
const ASKS_PER_HOUR = 20;
const HOUR_MS = 3_600_000;
/** After a no they have no time for so many minutes. */
const BUSY_MINUTES = [5, 11] as const;
/** Tables a party can go to. Competitive never seats friends together. */
const PARTY_TABLE = /^(CLUB-[A-Z0-9]{5}(-[A-Z0-9]{6})?|CASUAL-[A-Z0-9]{8})$/;
/** The object sleeps between two messages: whatever has to last is stored. */
const PARTIES_KEY = 'parties';
const BUSY_KEY = 'busy';
const ASKS_KEY = 'asks';

interface Page { account: string; place: SocialHello['place'] }

const roomOf = (table: string) => splitInviteCode(table).roomCode;
const refused = (code: string, status = 409) => json({ error: code }, status);

export class SocialHub extends DurableObject<HubEnv> {
  private readonly friends: FriendBook;
  private readonly parties: Parties;
  /** `<account>|<key of a friend>`: until when they have no time. */
  private readonly busy: Map<string, number>;
  /** When an account asked somebody lately. */
  private readonly asks: Map<string, number[]>;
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

  private presenceOf(account: string): Presence {
    const pages = this.pages(account).map((ws) => ws.deserializeAttachment() as Page);
    if (!pages.length) return 'offline';
    return pages.some((p) => p.place === 'table') ? 'table' : 'online';
  }

  private online(): string[] {
    return [...new Set(this.pages().map((ws) => (ws.deserializeAttachment() as Page).account))];
  }

  private async stateFor(account: string, now: number): Promise<SocialState> {
    const rows = await this.friends.list(account, now);
    const simulated = rows.flatMap((r) => (r.state === 'friend' && r.person.kind === 'simulated' ? [r.person.name] : []));
    const where = new Map(simulated.length ? (await this.directory.whereabouts(simulated)).map((w, i) => [simulated[i]!, w.presence]) : []);
    const party = this.parties.of(account);
    const friend = (r: FriendRow): Friend => {
      const key = keyOfPerson(r.person);
      return {
        id: r.id,
        name: r.person.name,
        rp: r.rp,
        league: leagueAt(r.rp, now),
        presence: r.person.kind === 'account' ? this.presenceOf(r.person.id) : where.get(r.person.name) ?? 'offline',
        busy: (this.busy.get(`${account}|${key}`) ?? 0) > now,
        inParty: party?.members.some((m) => m.key === key) ?? false,
      };
    };
    const short = (r: FriendRow) => ({ id: r.id, name: r.person.name, rp: r.rp, league: leagueAt(r.rp, now) });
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
    await Promise.all([...new Set(accounts)].filter((a) => this.pages(a).length).map(async (account) => {
      const state = await this.stateFor(account, now);
      const text = JSON.stringify(state);
      if (this.shown.get(account) === text) return;
      this.shown.set(account, text);
      this.shownParty.set(account, this.partyText(account));
      this.send(account, { type: 'state', state });
    }));
  }

  private partyText(account: string): string {
    return JSON.stringify([this.parties.viewFor(account), this.parties.invitesFor(account)]);
  }

  /** Friends among the people who have a page open: their lists show this account. */
  private async tellFriendsOf(account: string, now: number): Promise<void> {
    const rows = await this.friends.list(account, now);
    await this.push(rows.flatMap((r) => (r.person.kind === 'account' && r.state === 'friend' ? [r.person.id] : [])), now);
  }

  private async open(account: string): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    const before = this.presenceOf(account);
    const pages = this.pages(account);
    for (const old of pages.slice(0, Math.max(0, pages.length - MAX_SOCKETS + 1))) old.close(4001, 'made room');
    this.ctx.acceptWebSocket(server, [account]);
    server.serializeAttachment({ account, place: 'lobby' } satisfies Page);
    const now = Date.now();
    const state = await this.stateFor(account, now);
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
    const before = this.presenceOf(page.account);
    ws.serializeAttachment({ ...page, place: hello.place } satisfies Page);
    if (this.presenceOf(page.account) !== before) await this.tellFriendsOf(page.account, Date.now());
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
    const answer = await this.act(route, account, body as Record<string, unknown>, now);
    if (answer instanceof Response) return answer;
    await this.settle(now);
    await this.push([account, ...answer], now);
    return json({ state: await this.stateFor(account, now) });
  }

  /** Returns everybody whose list of friends changed, or why it did not work. */
  private async act(route: string, account: string, body: Record<string, unknown>, now: number): Promise<string[] | Response> {
    const id = typeof body.id === 'string' ? body.id : '';
    const yes = body.yes === true;
    switch (route) {
      case 'friends/request': return this.ask(account, body.ref, now);
      case 'friends/answer': {
        const other = await this.friends.answer(account, id, yes, now);
        if (!other) return refused('GONE');
        this.send(other, { type: 'note', note: { kind: yes ? 'friend-yes' : 'friend-no', name: await this.nameOf(account) } });
        return [other];
      }
      case 'friends/remove': {
        const other = await this.friends.remove(account, id);
        return other ? [other] : [];
      }
      case 'party/invite': return this.invite(account, id, body.table, body.duel === true, now);
      case 'party/answer': return this.parties.answer(account, id, yes, now) ? [] : refused('GONE');
      case 'party/leave': this.parties.leave(account); return [];
      case 'party/drop': return this.parties.drop(account, id) ? [] : refused('GONE');
      case 'party/go':
        if (typeof body.table !== 'string' || !PARTY_TABLE.test(body.table)) return refused('BAD_REQUEST', 400);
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
    const recent = (this.asks.get(account) ?? []).filter((t) => t > now - HOUR_MS);
    if (recent.length >= ASKS_PER_HOUR) return refused('RATE_LIMITED', 429);
    const found = await findPlayer(this.env, ref, account, now);
    if (!found?.person) return refused('NOBODY');
    const result = await this.friends.ask(account, found.person, 'table' in ref, now);
    if (result === 'full' || result === 'refused' || result === 'yourself') return refused(result.toUpperCase());
    this.asks.set(account, [...recent, now]);
    for (const [who, times] of this.asks) if (times.at(-1)! <= now - HOUR_MS) this.asks.delete(who);
    this.ctx.storage.kv.put(ASKS_KEY, [...this.asks]);
    if (found.person.kind !== 'account') return [];
    if (result === 'friend') this.send(found.person.id, { type: 'note', note: { kind: 'friend-yes', name: await this.nameOf(account) } });
    return [found.person.id];
  }

  private async invite(account: string, id: string, table: unknown, duel: boolean, now: number): Promise<string[] | Response> {
    if (table !== undefined && (typeof table !== 'string' || !PARTY_TABLE.test(table))) return refused('BAD_REQUEST', 400);
    const row = (await this.friends.list(account, now)).find((r) => r.id === id && r.state === 'friend');
    if (!row) return refused('GONE');
    const { person } = row;
    const who: Joiner = { key: keyOfPerson(person), name: person.name, simulated: person.kind === 'simulated' };
    if ((this.busy.get(`${account}|${who.key}`) ?? 0) > now) return refused('BUSY');
    const from: Joiner = { key: account, name: await this.nameOf(account), simulated: false };
    const party = this.parties.idFor(account);
    if (this.parties.of(account)?.members.some((m) => m.key === who.key)) return [];
    // Simulated or not: whoever sits in a round is not free.
    if (who.simulated ? !(await this.directory.holdForParty(party, who.name)) : this.presenceOf(who.key) !== 'online') return refused('AWAY');
    const answer = who.simulated ? { at: Math.round(answersInviteAt(now, Math.random)), yes: Math.random() < YES_SHARE } : undefined;
    const result = this.parties.invite(from, who, now, { answer, id: party, duel });
    if (result !== 'asked') {
      if (who.simulated) await this.directory.releaseRegulars(party, [who.name]);
      return result === 'full' ? refused('FULL') : [];
    }
    if (typeof table === 'string') this.parties.go(account, table);
    return [];
  }

  /** RPC from the worker: the account is deleted, its rows are gone already. */
  async forget(account: string): Promise<void> {
    this.parties.forget(account);
    for (const ws of this.pages(account)) ws.close(4401, 'account deleted');
    const now = Date.now();
    await this.settle(now);
    await this.push(this.online(), now);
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
    const online = this.online();
    for (const { to, name, yes } of await this.friends.answered(online, now)) {
      this.send(to, { type: 'note', note: { kind: yes ? 'friend-yes' : 'friend-no', name } });
    }
    const simulated = this.parties.records().flatMap((p) => p.members.filter((m) => m.simulated && !m.asked).map((m) => ({ party: p, name: m.name })));
    const seated = simulated.filter(({ party }) => party.table);
    const holders = seated.length ? await this.directory.whereabouts(seated.map((s) => s.name)) : [];
    const sits = new Set(seated.filter((s, i) => holders[i]!.holder === roomOf(s.party.table!)).map((s) => s.name));
    for (const p of this.parties.records()) {
      const names = p.members.flatMap((m) => (m.simulated && (m.asked || !p.table) ? [m.name] : []));
      if (names.length) await this.directory.renewRegulars(p.id, names);
    }
    this.parties.tick(now, (key) => this.presenceOf(key) !== 'offline', (name) => sits.has(name));
    await this.settle(now);
    await this.push(online, now);
  }

  private async arm(now: number): Promise<void> {
    const online = this.online();
    const busyParty = this.parties.records().length > 0;
    const times = [
      this.parties.nextAt(),
      await this.friends.nextAnswerAt(online),
      online.length || busyParty ? now + REFRESH_MS : null,
    ].filter((t): t is number => t !== null);
    if (times.length) await this.ctx.storage.setAlarm(Math.max(now + 250, Math.min(...times)));
    else await this.ctx.storage.deleteAlarm();
  }
}
