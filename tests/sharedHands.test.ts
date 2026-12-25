import { beforeEach, describe, expect, it } from 'vitest';
import type { Seated } from '../party/table/model';
import type { HandReplay } from '../shared/replay/handReplay';
import type { SharedHand } from '../shared/replay/sharedHand';
import { forgetHands, D1HandShelf, GUEST_KEPT_MS, MAX_SHARED } from '../worker/handShelf';
import { handleHands } from '../worker/sharedHands';
import { addAccount } from './support/account';
import { rows, sqliteD1, type FakeD1 } from './support/sqlite';

const NOW = Date.UTC(2026, 11, 23, 20);
const here = { hands: 1, won: 0 };
const account = (id: string): Seated => ({ kind: 'account', accountId: id, name: id, here });
const sim = (name: string): Seated => ({ kind: 'simulated', name, rpFloor: null, here });
const guest = (name: string): Seated => ({ kind: 'guest', name, here });

const replayOf = (names: string[], pot = 20): HandReplay => ({
  v: 1, at: NOW, maxSeats: 6, sb: 5, bb: 10, dealer: 0, sbSeat: 0, bbSeat: 1, board: [],
  seats: names.map((name, seat) => ({ seat, name, stack: 5000 })),
  actions: [{ seat: 0, street: 'preflop', action: 'raise', chips: pot - 15 }, ...names.slice(1).map((_, i) => ({ seat: i + 1, street: 'preflop' as const, action: 'fold' as const, chips: 0 }))],
  wins: [{ seat: 0, chips: pot }],
});
const put = (people: Seated[], pot?: number, now = NOW) => shelf.put(replayOf(people.length > 1 ? people.map((p) => p.name) : [people[0].name, 'Niemand'], pot), new Map(people.map((p, i) => [i, p])), now);

let db: FakeD1;
let shelf: D1HandShelf;
const befriend = (a: string, b: string, name: string | null = null) =>
  db.db.prepare(`INSERT INTO friends(id, account_id, other_key, state, since_ms, sim_name) VALUES (?, ?, ?, 'friend', 1, ?)`).run(`f_${a}${b}`, a, b, name);
const namesOf = (hand: SharedHand | null) => hand!.replay.seats.map((s) => s.name);

beforeEach(() => {
  db = sqliteD1();
  for (const id of ['ana', 'ben', 'cem']) addAccount(db, id);
  shelf = new D1HandShelf(db);
  befriend('ana', 'ben');
  befriend('ben', 'ana');
  befriend('ana', 'sim:mina', 'Mina');
});

describe('a shared hand', () => {
  it('names the one who shares and their friends, nobody else', async () => {
    const { id, key } = await put([account('ana'), account('ben'), account('cem'), sim('Mina'), sim('Kenji'), guest('Gina')]);
    expect(key).toBeNull();
    expect(id).toMatch(/^[2-9A-Z]{20}$/);
    expect(namesOf(await shelf.get(id, null, null, NOW))).toEqual(['ana', 'ben', 'Spieler 3', 'Mina', 'Spieler 5', 'Spieler 6']);
    const stored = JSON.stringify(rows(db.db, 'SELECT replay FROM shared_hands'));
    for (const name of ['ben', 'cem', 'Kenji', 'Gina']) expect(stored).not.toContain(name);
  });

  it('forgets the name of somebody who is no friend any more, or who is gone', async () => {
    const { id } = await put([account('ana'), account('ben')]);
    db.db.exec(`DELETE FROM friends WHERE account_id = 'ana' AND other_key = 'ben'`);
    expect(namesOf(await shelf.get(id, null, null, NOW))).toEqual(['ana', 'Spieler 2']);
    await db.batch(forgetHands(db, 'ben'));
    expect(rows(db.db, 'SELECT * FROM shared_hand_friends')).toEqual([]);
    await db.batch(forgetHands(db, 'ana'));
    expect(await shelf.get(id, null, null, NOW)).toBeNull();
  });

  it('of a guest goes after 30 days or with the key', async () => {
    const first = await put([guest('Gina'), account('ben')]);
    expect(namesOf(await shelf.get(first.id, null, null, NOW + GUEST_KEPT_MS - 1))).toEqual(['Gina', 'Spieler 2']);
    expect(await shelf.get(first.id, null, null, NOW + GUEST_KEPT_MS)).toBeNull();
    const second = await put([guest('Gina')], 20, NOW + GUEST_KEPT_MS);
    expect(rows(db.db, 'SELECT id FROM shared_hands')).toEqual([{ id: second.id }]);
    expect(await shelf.remove(second.id, { account: 'ana', key: first.key })).toBe(false);
    expect(await shelf.remove(second.id, { account: null, key: second.key })).toBe(true);
  });

  it('makes room for newer ones of the same account', async () => {
    const { id } = await put([account('ana')]);
    await put([account('ben')]);
    for (let i = 1; i <= MAX_SHARED; i++) await put([account('ana')], 20, NOW + i);
    expect(await shelf.get(id, null, null, NOW)).toBeNull();
    expect(rows(db.db, `SELECT count(*) AS n FROM shared_hands`)).toEqual([{ n: MAX_SHARED + 1 }]);
  });
});

describe('the hand of the week', () => {
  it('has the most stickers among friends, then the biggest pot', async () => {
    const lastWeek = await put([account('ana')], 5000, NOW - 7 * 24 * 3600_000);
    const small = await put([account('ana')], 100);
    const big = await put([account('ben')], 900);
    const stranger = await put([account('cem')], 9000);
    expect(await shelf.week('ana', NOW)).toMatchObject({ id: big.id, by: 'ben', stickers: 0 });
    for (const id of [small.id, stranger.id, lastWeek.id]) await shelf.stick(id, 'g:somebody', 'gg', NOW);
    expect(await shelf.week('ana', NOW)).toMatchObject({ id: small.id, by: 'ana', stickers: 1 });
    expect(await shelf.week('cem', NOW)).toMatchObject({ id: stranger.id });
    expect((await shelf.album('ana')).map((h) => h.id)).toEqual([small.id, lastWeek.id]);
  });
});

describe('over the web', () => {
  const SITE = 'https://unit.invalid';
  const ask = (path: string, who: string | null = null, method = 'GET', body?: unknown, headers: Record<string, string> = { Origin: SITE, 'Content-Type': 'application/json' }) =>
    handleHands(new Request(`${SITE}/api/hands/${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers }) }), db, async () => who);
  const visitor = 'browser-of-somebody-1';

  it('everybody with the link watches and leaves one sticker', async () => {
    const { id } = await shelf.put(replayOf(['ana', 'ben']), new Map([[0, account('ana')]]), Date.now());
    expect(await (await ask(id)).json()).toMatchObject({ sentence: 'ana gewinnt ohne Showdown', mine: false, stickers: [], mySticker: null });
    expect(await (await ask(id, 'ana')).json()).toMatchObject({ mine: true });
    await ask(`${id}/sticker`, null, 'POST', { sticker: 'gg', visitor });
    await ask(`${id}/sticker`, 'ben', 'POST', { sticker: 'gg' });
    expect(await (await ask(`${id}/sticker`, null, 'POST', { sticker: 'nod', visitor })).json()).toMatchObject({ mySticker: 'nod', stickers: [{ id: 'gg', count: 1 }, { id: 'nod', count: 1 }] });
    expect(await (await ask(`${id}/sticker`, null, 'POST', { sticker: null, visitor })).json()).toMatchObject({ mySticker: null, stickers: [{ id: 'gg', count: 1 }] });
  });

  it('refuses what is not allowed', async () => {
    const { id } = await put([account('ana')], 20, Date.now());
    const status = async (...a: Parameters<typeof ask>) => (await ask(...a)).status;
    expect(await status('ABC')).toBe(404);
    expect(await status('A'.repeat(20))).toBe(410);
    expect(await status('week')).toBe(401);
    expect(await status(`${id}/sticker`, null, 'POST', { sticker: 'nope', visitor })).toBe(400);
    expect(await status(`${id}/sticker`, null, 'POST', { sticker: 'gg' })).toBe(400);
    expect(await status(`${id}/sticker`, 'ben', 'POST', { sticker: 'gg' }, { Origin: 'https://other.invalid', 'Content-Type': 'application/json' })).toBe(403);
    expect(await status(id, 'ben', 'DELETE', {})).toBe(403);
    expect(await status(id, null, 'DELETE', {})).toBe(403);
    expect(await status(id, 'ana', 'DELETE', {})).toBe(200);
    expect(await status(id, 'ana')).toBe(410);
  });
});
