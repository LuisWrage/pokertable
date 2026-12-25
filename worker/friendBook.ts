/**
 * Friends of the accounts in the global D1 (table friends, migration global/0011). Everybody has rows of their own, so a
 * list is one read and nobody can touch the list of another account except by asking, answering and parting.
 */
import type { D1Like, D1PreparedLike } from '../party/persistence/ingest';
import type { Meeting } from '../party/table/options';
import { answersRequestAt, rankPointsOf, YES_SHARE } from '../party/social/persona';
import { seasonAt } from '../shared/competitive/season';
import type { Rivalry } from '../shared/social/rivalry';
import type { Relation } from '../shared/social/types';
import { randomCode } from '../shared/utils/randomCode';

export const MAX_FRIENDS = 100;
export const MAX_ASKED = 30;
/** Somebody who said no is not asked again before that. */
export const REFUSED_MS = 3 * 24 * 60 * 60 * 1000;

/** Somebody one can be friends with. */
export type Person =
  | { kind: 'account'; id: string; name: string }
  | { kind: 'simulated'; name: string; rp: number | null };

export interface FriendRow {
  id: string;
  state: 'sent' | 'received' | 'friend' | 'refused';
  sinceMs: number;
  person: Person;
  /** RP of this season. Somebody without a ranked hand has 0, whoever they are. */
  rp: number;
  /** The hands with them since the two are friends. */
  rivalry: Rivalry;
}

interface Raw {
  account_id: string; id: string; other_key: string; state: FriendRow['state']; since_ms: number;
  sim_name: string | null; sim_rp: number | null; name: string | null; rp: number | null; answer_ms: number | null;
  duel_hands: number; duel_won: number; duel_lost: number; duel_pot_bb: number; duel_pot_mine: number;
}

const keyOfSimulated = (name: string) => `sim:${name.normalize('NFKC').toLowerCase()}`;
export const keyOfPerson = (p: Person): string => (p.kind === 'account' ? p.id : keyOfSimulated(p.name));

/** A friend, or somebody who may still become one. */
const takesRoom = (r: FriendRow) => r.state === 'friend' || r.state === 'sent';
const newId = () => `f_${randomCode(16)}`;

export type AskResult = 'sent' | 'friend' | 'already' | 'refused' | 'full' | 'yourself';

export class FriendBook {
  constructor(private readonly db: D1Like, private readonly random: () => number = Math.random) {}

  /** Everybody on the list of an account, answers that are due included. */
  async list(accountId: string, now: number): Promise<FriendRow[]> {
    return (await this.lists([accountId], now)).get(accountId)!;
  }

  /** The lists of many accounts with one read. Only when an answer or the end of a refusal is due it writes as well. */
  async lists(accountIds: readonly string[], now: number): Promise<Map<string, FriendRow[]>> {
    const ids = JSON.stringify(accountIds);
    const read = async () => (await this.db.prepare(`SELECT f.account_id, f.id, f.other_key, f.state, f.since_ms, f.sim_name, f.sim_rp, f.answer_ms,
        f.duel_hands, f.duel_won, f.duel_lost, f.duel_pot_bb, f.duel_pot_mine,
        p.display_name AS name, s.rp
      FROM friends f LEFT JOIN players p ON p.id = f.other_key
      LEFT JOIN account_seasons s ON s.account_id = f.other_key AND s.season = ?2
      WHERE f.account_id IN (SELECT value FROM json_each(?1)) ORDER BY f.since_ms`).bind(ids, seasonAt(now).id).all<Raw>()).results;
    let raws = await read();
    if (raws.some((r) => (r.answer_ms !== null && r.answer_ms <= now) || (r.state === 'refused' && r.since_ms <= now - REFUSED_MS))) {
      await this.db.batch([
        this.db.prepare(`UPDATE friends SET state = CASE answer WHEN 1 THEN 'friend' ELSE 'refused' END, since_ms = answer_ms,
          answer_ms = NULL, answer = NULL WHERE account_id IN (SELECT value FROM json_each(?1)) AND answer_ms <= ?2`).bind(ids, now),
        this.db.prepare(`DELETE FROM friends WHERE account_id IN (SELECT value FROM json_each(?1)) AND state = 'refused' AND since_ms <= ?2`).bind(ids, now - REFUSED_MS),
      ]);
      raws = await read();
    }
    const lists = new Map<string, FriendRow[]>(accountIds.map((id) => [id, []]));
    for (const r of raws) {
      const base = { id: r.id, state: r.state, sinceMs: r.since_ms, rivalry: { hands: r.duel_hands, won: r.duel_won, lost: r.duel_lost, potBb: r.duel_pot_bb, potMine: r.duel_pot_mine === 1 } };
      if (r.sim_name) lists.get(r.account_id)!.push({ ...base, person: { kind: 'simulated', name: r.sim_name, rp: r.sim_rp }, rp: rankPointsOf(r.sim_name, now) ?? r.sim_rp ?? 0 });
      else if (r.name !== null) lists.get(r.account_id)!.push({ ...base, person: { kind: 'account', id: r.other_key, name: r.name }, rp: r.rp ?? 0 });
    }
    return lists;
  }

  /** Answers of simulated players these accounts have not heard yet. `list` writes them down. */
  async answered(accountIds: readonly string[], now: number): Promise<Array<{ to: string; name: string; yes: boolean }>> {
    if (!accountIds.length) return [];
    const { results } = await this.db.prepare(`SELECT account_id AS "to", sim_name AS name, answer AS yes FROM friends
      WHERE answer_ms <= ?2 AND account_id IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(accountIds), now).all<{ to: string; name: string; yes: number }>();
    return results.map((r) => ({ ...r, yes: r.yes === 1 }));
  }

  /** The next answer of a simulated player for one of these accounts. */
  async nextAnswerAt(accountIds: readonly string[]): Promise<number | null> {
    if (!accountIds.length) return null;
    const row = await this.db.prepare(`SELECT min(answer_ms) AS at FROM friends WHERE answer_ms IS NOT NULL
      AND account_id IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(accountIds)).first<{ at: number | null }>();
    return row?.at ?? null;
  }

  /** `together`: both sit at the same table right now. */
  async ask(accountId: string, person: Person, together: boolean, now: number): Promise<AskResult> {
    const key = keyOfPerson(person);
    if (key === accountId) return 'yourself';
    const list = await this.list(accountId, now);
    const known = list.find((r) => keyOfPerson(r.person) === key);
    if (known && known.state !== 'received') return known.state === 'refused' ? 'refused' : 'already';
    if (list.filter(takesRoom).length >= MAX_FRIENDS) return 'full';
    if (known) return (await this.answer(accountId, known.id, true, now)) ? 'friend' : 'already';
    if (list.filter((r) => r.state === 'sent').length >= MAX_ASKED) return 'full';
    if (person.kind === 'simulated') {
      await this.db.prepare(`INSERT INTO friends(id, account_id, other_key, state, since_ms, sim_name, sim_rp, answer_ms, answer)
        SELECT ?2, player_id, ?3, 'sent', ?4, ?5, ?6, ?7, ?8 FROM accounts WHERE player_id = ?1 ON CONFLICT DO NOTHING`)
        .bind(accountId, newId(), key, now, person.name, person.rp, Math.round(answersRequestAt(person.name, now, together, this.random)), Number(this.random() < YES_SHARE)).run();
      return 'sent';
    }
    // Somebody whose list of open requests is full gets no more of them.
    const waiting = await this.db.prepare(`SELECT count(*) AS n FROM friends WHERE account_id = ?1 AND state = 'received'`).bind(key).first<{ n: number }>();
    if ((waiting?.n ?? 0) >= MAX_ASKED * 2) return 'full';
    const add = (owner: string, other: string, state: string) => this.db.prepare(`INSERT INTO friends(id, account_id, other_key, state, since_ms)
      SELECT ?1, a.player_id, b.player_id, ?4, ?5 FROM accounts a, accounts b WHERE a.player_id = ?2 AND b.player_id = ?3
      ON CONFLICT DO NOTHING`).bind(newId(), owner, other, state, now);
    await this.db.batch([
      // They were refused by this account once, and now it asks itself.
      this.db.prepare(`DELETE FROM friends WHERE account_id = ?1 AND other_key = ?2 AND state = 'refused'`).bind(key, accountId),
      add(accountId, key, 'sent'),
      add(key, accountId, 'received'),
    ]);
    return 'sent';
  }

  /** Answers a request that waits for this account. Null: there is none (any more). */
  async answer(accountId: string, id: string, yes: boolean, now: number): Promise<string | null> {
    const row = await this.db.prepare(`SELECT other_key FROM friends WHERE id = ?1 AND account_id = ?2 AND state = 'received'`).bind(id, accountId).first<{ other_key: string }>();
    if (!row) return null;
    const set = (owner: string, other: string, state: string) =>
      this.db.prepare('UPDATE friends SET state = ?3, since_ms = ?4 WHERE account_id = ?1 AND other_key = ?2').bind(owner, other, state, now);
    await this.db.batch(yes
      ? [set(accountId, row.other_key, 'friend'), set(row.other_key, accountId, 'friend')]
      : [this.db.prepare('DELETE FROM friends WHERE id = ?1').bind(id), set(row.other_key, accountId, 'refused')]);
    return row.other_key;
  }

  /** Hands this account was dealt into together with others. Only the row of a friend takes them. */
  async meet(accountId: string, bookingId: string, met: readonly Meeting[]): Promise<void> {
    if (!met.length) return;
    await this.db.batch(met.map((m) => this.db.prepare(`UPDATE friends SET duel_hands = duel_hands + ?4, duel_won = duel_won + ?5, duel_lost = duel_lost + ?6,
        duel_pot_mine = CASE WHEN ?7 > duel_pot_bb THEN ?8 ELSE duel_pot_mine END, duel_pot_bb = max(duel_pot_bb, ?7), duel_last = ?3
      WHERE account_id = ?1 AND other_key = ?2 AND state = 'friend' AND duel_last IS NOT ?3`)
      .bind(accountId, 'account' in m ? m.account : keyOfSimulated(m.simulated), bookingId, m.rivalry.hands, m.rivalry.won, m.rivalry.lost, m.rivalry.potBb, Number(m.rivalry.potMine))));
  }

  /** No room for another friend. Whoever was asked may still say yes, so an open request already takes a place. */
  async isFull(accountId: string): Promise<boolean> {
    const row = await this.db.prepare(`SELECT count(*) AS n FROM friends WHERE account_id = ?1 AND state IN ('friend','sent')`).bind(accountId).first<{ n: number }>();
    return row!.n >= MAX_FRIENDS;
  }

  /** Takes a friend off both lists, or takes a request back. Returns the account that lost the row as well. */
  async remove(accountId: string, id: string): Promise<string | null> {
    const row = await this.db.prepare(`SELECT other_key FROM friends WHERE id = ?1 AND account_id = ?2 AND state IN ('friend','sent')`).bind(id, accountId).first<{ other_key: string }>();
    if (!row) return null;
    const drop = (owner: string, other: string) => this.db.prepare('DELETE FROM friends WHERE account_id = ?1 AND other_key = ?2').bind(owner, other);
    await this.db.batch([drop(accountId, row.other_key), drop(row.other_key, accountId)]);
    return row.other_key.startsWith('sim:') ? null : row.other_key;
  }
}

/** What the player window says about the two. */
export const relationOf = (row: FriendRow | undefined): Relation =>
  !row ? 'none' : row.state === 'sent' ? 'asked' : row.state === 'received' ? 'asks' : row.state;

/** Everything about an account that is deleted: its own list and its name on the lists of others. */
export const forgetFriends = (db: D1Like, accountId: string): D1PreparedLike[] => [
  db.prepare('DELETE FROM friends WHERE account_id = ?1').bind(accountId),
  db.prepare('DELETE FROM friends WHERE other_key = ?1').bind(accountId),
];
