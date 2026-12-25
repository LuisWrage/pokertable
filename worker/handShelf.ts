/**
 * Hands somebody shared by link, in the global D1 (migration global/0012). Names: the one who shares is named, so are their
 * friends as long as they are friends, everybody else is "Spieler 2".
 */
import type { D1Like, D1PreparedLike } from '../party/persistence/ingest';
import type { HandShelf, SharedLink } from '../party/table/keptHands';
import type { Seated } from '../party/table/model';
import { potOf, sentenceOf } from '../shared/replay/handMoment';
import type { HandReplay } from '../shared/replay/handReplay';
import type { AlbumHand, SharedHand, WeekHand } from '../shared/replay/sharedHand';
import { startOfWeek, weekNumber } from '../shared/utils/germanTime';
import { randomCode } from '../shared/utils/randomCode';
import { FriendBook, keyOfPerson } from './friendBook';
import type { PushBook } from './push';

/** Hands of guests go by themselves. */
export const GUEST_KEPT_MS = 30 * 24 * 60 * 60 * 1000;
/** Hands one account keeps. The oldest one makes room. */
export const MAX_SHARED = 200;
const TOLD_AGAIN_MS = 60 * 60 * 1000;
const ALBUM_SIZE = 12;

interface Row { id: string; account_id: string | null; replay: string; shared_ms: number }
interface Counted extends Row { stickers: number; by_name: string }

const keyOfSeated = (s: Seated): string | null =>
  s.kind === 'account' ? s.accountId : s.kind === 'simulated' ? keyOfPerson({ kind: 'simulated', name: s.name, rp: null }) : null;

async function hashOf(key: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export class D1HandShelf implements HandShelf {
  constructor(private readonly db: D1Like) {}

  async put(replay: HandReplay, people: ReadonlyMap<number, Seated>, now: number): Promise<SharedLink> {
    const sharer = people.get(0);
    const account = sharer?.kind === 'account' ? sharer.accountId : null;
    const friends = new Set(account ? (await new FriendBook(this.db).list(account, now)).filter((r) => r.state === 'friend').map((r) => keyOfPerson(r.person)) : []);
    const isFriend = (seat: number) => {
      const seated = people.get(seat);
      const key = seated && keyOfSeated(seated);
      return !!key && friends.has(key);
    };
    const written: HandReplay = {
      ...replay,
      // A simulated friend has no account whose name could be looked up later.
      seats: replay.seats.map((s, i) => (s.seat === 0 || (isFriend(s.seat) && people.get(s.seat)?.kind === 'simulated') ? s : { ...s, name: `Spieler ${i + 1}` })),
    };
    const id = randomCode(20);
    const key = account ? null : randomCode(20);
    await this.db.batch([
      this.db.prepare('DELETE FROM shared_hands WHERE expires_ms <= ?1').bind(now),
      this.db.prepare(`INSERT INTO shared_hands(id, account_id, key_hash, replay, pot_bb, shared_ms, expires_ms) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`)
        .bind(id, account, key && (await hashOf(key)), JSON.stringify(written), potOf(replay) / replay.bb, now, account ? null : now + GUEST_KEPT_MS),
      ...[...people].flatMap(([seat, p]) => (seat !== 0 && p.kind === 'account' && isFriend(seat)
        ? [this.db.prepare('INSERT INTO shared_hand_friends(hand_id, seat, account_id) VALUES (?1, ?2, ?3)').bind(id, seat, p.accountId)] : [])),
      ...(account ? [this.db.prepare(`DELETE FROM shared_hands WHERE account_id = ?1 AND id NOT IN
        (SELECT id FROM shared_hands WHERE account_id = ?1 ORDER BY shared_ms DESC, id LIMIT ?2)`).bind(account, MAX_SHARED)] : []),
    ]);
    return { id, key };
  }

  /** `viewer`: account id, null for a guest. `visitor`: whose sticker is "mine". */
  async get(id: string, viewer: string | null, visitor: string | null, now: number): Promise<SharedHand | null> {
    const row = await this.db.prepare(`SELECT id, account_id, replay, shared_ms FROM shared_hands WHERE id = ?1 AND (expires_ms IS NULL OR expires_ms > ?2)`).bind(id, now).first<Row>();
    if (!row) return null;
    const [[replay], { results: stickers }, mine] = await Promise.all([
      this.named([row]),
      this.db.prepare('SELECT sticker AS id, count(*) AS count FROM shared_hand_stickers WHERE hand_id = ?1 GROUP BY sticker ORDER BY count DESC, min(put_ms), sticker').bind(id).all<{ id: string; count: number }>(),
      visitor ? this.db.prepare('SELECT sticker FROM shared_hand_stickers WHERE hand_id = ?1 AND visitor = ?2').bind(id, visitor).first<{ sticker: string }>() : null,
    ]);
    return { id, sentence: sentenceOf(replay), replay, stickers, mySticker: mine?.sticker ?? null, mine: !!viewer && row.account_id === viewer };
  }

  /** Puts the friends' names of today into the replays. */
  private async named(rows: readonly Row[]): Promise<HandReplay[]> {
    const { results } = await this.db.prepare(`SELECT f.hand_id AS hand, f.seat, p.display_name AS name FROM shared_hand_friends f
      JOIN shared_hands h ON h.id = f.hand_id
      JOIN friends r ON r.account_id = h.account_id AND r.other_key = f.account_id AND r.state = 'friend'
      JOIN players p ON p.id = f.account_id
      WHERE f.hand_id IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(rows.map((r) => r.id))).all<{ hand: string; seat: number; name: string }>();
    return rows.map((row) => {
      const replay = JSON.parse(row.replay) as HandReplay;
      const names = new Map(results.filter((r) => r.hand === row.id).map((r) => [r.seat, r.name]));
      return { ...replay, seats: replay.seats.map((s) => (names.has(s.seat) ? { ...s, name: names.get(s.seat)! } : s)) };
    });
  }

  /** One sticker per visitor; null takes it back. False: there is no such hand. */
  async stick(id: string, visitor: string, sticker: string | null, now: number): Promise<boolean> {
    if (!sticker) {
      await this.db.prepare('DELETE FROM shared_hand_stickers WHERE hand_id = ?1 AND visitor = ?2').bind(id, visitor).run();
      return true;
    }
    const { meta } = await this.db.prepare(`INSERT INTO shared_hand_stickers(hand_id, visitor, sticker, put_ms)
      SELECT id, ?2, ?3, ?4 FROM shared_hands WHERE id = ?1 AND (expires_ms IS NULL OR expires_ms > ?4)
      ON CONFLICT(hand_id, visitor) DO UPDATE SET sticker = excluded.sticker, put_ms = excluded.put_ms`).bind(id, visitor, sticker, now).run();
    return meta.changes > 0;
  }

  /** The one who shared it hears that somebody answered, at most once in `TOLD_AGAIN_MS` for a hand. A friend is named. */
  async tellSharer(id: string, visitor: string, push: Pick<PushBook, 'tell'>, now: number): Promise<void> {
    const { results } = await this.db.prepare(`UPDATE shared_hands SET told_ms = ?3 WHERE id = ?1 AND account_id IS NOT NULL AND 'a:' || account_id <> ?2 AND told_ms <= ?3 - ?4 RETURNING account_id, replay`)
      .bind(id, visitor, now, TOLD_AGAIN_MS).all<Pick<Row, 'account_id' | 'replay'>>();
    const hand = results[0];
    if (!hand) return;
    const friend = await this.db.prepare(`SELECT p.display_name AS name FROM friends f JOIN players p ON p.id = f.other_key WHERE f.account_id = ?1 AND 'a:' || f.other_key = ?2 AND f.state = 'friend'`)
      .bind(hand.account_id, visitor).first<{ name: string }>();
    await push.tell([`a:${hand.account_id}`], 'hands', {
      title: `${friend?.name ?? 'Jemand'} hat auf deine Hand geantwortet`, body: sentenceOf(JSON.parse(hand.replay) as HandReplay), path: `/hand/${id}`, tag: `hand-${id}`,
    }, 24 * 3600, now);
  }

  /** False: no such hand, or somebody else's. */
  async remove(id: string, by: { account: string | null; key: string | null }): Promise<boolean> {
    const { meta } = await this.db.prepare('DELETE FROM shared_hands WHERE id = ?1 AND (account_id = ?2 OR key_hash = ?3)')
      .bind(id, by.account, by.key && (await hashOf(by.key))).run();
    return meta.changes > 0;
  }

  /** The newest hands an account shared. */
  async album(accountId: string): Promise<AlbumHand[]> {
    const { results } = await this.db.prepare(`SELECT h.id, h.account_id, h.replay, h.shared_ms,
        (SELECT count(*) FROM shared_hand_stickers s WHERE s.hand_id = h.id) AS stickers
      FROM shared_hands h WHERE h.account_id = ?1 ORDER BY h.shared_ms DESC LIMIT ?2`).bind(accountId, ALBUM_SIZE).all<Counted>();
    return this.lines(results);
  }

  /** The hand of the week among an account and its friends: most stickers, then the biggest pot in big blinds. */
  async week(accountId: string, now: number): Promise<WeekHand | null> {
    const { results } = await this.db.prepare(`SELECT h.id, h.account_id, h.replay, h.shared_ms, p.display_name AS by_name,
        (SELECT count(*) FROM shared_hand_stickers s WHERE s.hand_id = h.id) AS stickers
      FROM shared_hands h JOIN players p ON p.id = h.account_id
      WHERE h.shared_ms >= ?2 AND (h.account_id = ?1 OR h.account_id IN (SELECT other_key FROM friends WHERE account_id = ?1 AND state = 'friend'))
      ORDER BY stickers DESC, h.pot_bb DESC, h.shared_ms LIMIT 1`).bind(accountId, startOfWeek(weekNumber(now))).all<Counted>();
    const [line] = await this.lines(results);
    return line ? { ...line, by: results[0].by_name } : null;
  }

  private async lines(rows: readonly Counted[]): Promise<AlbumHand[]> {
    if (!rows.length) return [];
    const replays = await this.named(rows);
    return rows.map((r, i) => ({ id: r.id, sentence: sentenceOf(replays[i]), sharedMs: r.shared_ms, stickers: r.stickers }));
  }
}

/** Everything about an account that is deleted: its hands, its name in the hands of others and its stickers. */
export const forgetHands = (db: D1Like, accountId: string): D1PreparedLike[] => [
  db.prepare('DELETE FROM shared_hands WHERE account_id = ?1').bind(accountId),
  db.prepare('DELETE FROM shared_hand_friends WHERE account_id = ?1').bind(accountId),
  db.prepare(`DELETE FROM shared_hand_stickers WHERE visitor = 'a:' || ?1`).bind(accountId),
];
