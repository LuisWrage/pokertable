import { beforeEach, describe, expect, it } from 'vitest';
import { SEASON_CAST } from '../shared/competitive/seasonField';
import { FriendBook, forgetFriends, keyOfPerson, MAX_ASKED, MAX_FRIENDS, REFUSED_MS, type Person } from '../worker/friendBook';
import { addAccount } from './support/account';
import { rows, sqliteD1, type FakeD1 } from './support/sqlite';

const NOW = Date.UTC(2026, 11, 24, 20);
const person = (id: string): Person => ({ kind: 'account', id, name: id });
const sim = (name: string, rp: number | null = null): Person => ({ kind: 'simulated', name, rp });
const [listed] = SEASON_CAST as [string];

let db: FakeD1;
let book: FriendBook;
const list = async (id: string, now = NOW) => (await book.list(id, now)).map((r) => `${r.person.name} ${r.state}`);

beforeEach(() => {
  db = sqliteD1();
  for (const id of ['ana', 'ben', 'cem']) addAccount(db, id);
  book = new FriendBook(db, () => 0.5);
});

describe('a request to a person', () => {
  it('waits on both lists and makes both friends with a yes', async () => {
    expect(await book.ask('ana', person('ben'), false, NOW)).toBe('sent');
    expect(await book.ask('ana', person('ben'), false, NOW)).toBe('already');
    expect([await list('ana'), await list('ben')]).toEqual([['ben sent'], ['ana received']]);
    const [request] = await book.list('ben', NOW);
    expect(await book.answer('ben', request.id, true, NOW + 5)).toBe('ana');
    expect([await list('ana'), await list('ben')]).toEqual([['ben friend'], ['ana friend']]);
    expect(await book.answer('ben', request.id, true, NOW + 6)).toBeNull();
  });

  it('that crosses the one of the other is a yes', async () => {
    await book.ask('ana', person('ben'), false, NOW);
    expect(await book.ask('ben', person('ana'), false, NOW)).toBe('friend');
    expect(await list('ana')).toEqual(['ben friend']);
  });

  it('with a no may come again after some days, or from the other side at once', async () => {
    const refuse = async () => {
      await book.ask('ana', person('ben'), false, NOW);
      await book.answer('ben', (await book.list('ben', NOW))[0].id, false, NOW);
    };
    await refuse();
    expect([await list('ana'), await list('ben')]).toEqual([['ben refused'], []]);
    expect(await book.ask('ana', person('ben'), false, NOW + REFUSED_MS - 1)).toBe('refused');
    expect(await book.ask('ben', person('ana'), false, NOW + 1)).toBe('sent');
    expect([await list('ana'), await list('ben')]).toEqual([['ben received'], ['ana sent']]);
    await book.answer('ana', (await book.list('ana', NOW))[0].id, false, NOW);
    expect(await book.ask('ben', person('ana'), false, NOW + REFUSED_MS)).toBe('sent');
  });

  it('can only be answered by the one who was asked', async () => {
    await book.ask('ana', person('ben'), false, NOW);
    const { id } = (await book.list('ben', NOW))[0];
    expect(await book.answer('cem', id, true, NOW)).toBeNull();
    expect(await book.answer('ana', id, true, NOW)).toBeNull();
    expect(await book.answer('ana', (await book.list('ana', NOW))[0].id, true, NOW)).toBeNull();
    expect(await book.remove('cem', id)).toBeNull();
    expect(await list('ben')).toEqual(['ana received']);
  });

  it('goes to nobody who has no account, and not to oneself', async () => {
    expect(await book.ask('ana', person('ana'), false, NOW)).toBe('yourself');
    await book.ask('ana', person('gone'), false, NOW);
    expect(await list('ana')).toEqual([]);
  });

  it('has an end: so many open ones, so many friends', async () => {
    for (let i = 0; i < MAX_ASKED; i++) expect(await book.ask('ana', sim(`Gast ${i}`), false, NOW)).toBe('sent');
    expect(await book.ask('ana', sim('Einer mehr'), false, NOW)).toBe('full');
    db.db.prepare("DELETE FROM friends").run();
    for (let i = 0; i < MAX_FRIENDS; i++) {
      db.db.prepare("INSERT INTO friends(id, account_id, other_key, state, since_ms, sim_name) VALUES (?, 'ana', ?, 'friend', 1, ?)").run(`f${i}`, `sim:g${i}`, `G${i}`);
    }
    expect(await book.ask('ana', person('ben'), false, NOW)).toBe('full');
    expect(await list('ben')).toEqual([]);
  });
});

describe('a request to a simulated player', () => {
  it('looks the same as one to a person and is answered at the moment that was drawn', async () => {
    expect(await book.ask('ana', sim('Mina'), true, NOW)).toBe('sent');
    expect(await list('ana')).toEqual(['Mina sent']);
    const at = (await book.nextAnswerAt(['ana', 'ben']))!;
    expect(at - NOW).toBeGreaterThanOrEqual(6_000);
    expect(at - NOW).toBeLessThanOrEqual(40_000);
    expect(await book.answered(['ana'], at - 1)).toEqual([]);
    expect(await book.answered(['ben'], at)).toEqual([]);
    expect(await book.answered(['ana'], at)).toEqual([{ to: 'ana', name: 'Mina', yes: true }]);
    expect(await list('ana', at)).toEqual(['Mina friend']);
    expect(await book.answered(['ana'], at)).toEqual([]);
    expect(await book.nextAnswerAt(['ana'])).toBeNull();
  });

  it('is a no about one time in three', async () => {
    book = new FriendBook(db, () => 0.66);
    await book.ask('ana', sim('Mina'), true, NOW);
    expect(await list('ana', NOW + 60_000)).toEqual(['Mina refused']);
    expect(await book.ask('ana', sim('mina'), true, NOW + 60_000)).toBe('refused');
    expect(await list('ana', NOW + 60_000 + REFUSED_MS)).toEqual([]);
  });

  it('keeps the RP they had when nobody knows better', async () => {
    await book.ask('ana', sim('Kuro77', 612), true, NOW);
    await book.ask('ana', sim(listed, 1), true, NOW + 1);
    const [met, ranked] = await book.list('ana', NOW);
    expect(met.rp).toBe(612);
    expect(ranked.rp).toBeGreaterThan(1);
  });
});

describe('a list', () => {
  const befriend = async (a: string, b: string) => {
    await book.ask(a, person(b), false, NOW);
    await book.ask(b, person(a), false, NOW);
  };

  it('loses a friend on both sides', async () => {
    await befriend('ana', 'ben');
    await befriend('ana', 'cem');
    expect(await book.remove('ana', (await book.list('ana', NOW)).find((r) => r.person.name === 'ben')!.id)).toBe('ben');
    expect([await list('ana'), await list('ben'), await list('cem')]).toEqual([['cem friend'], [], ['ana friend']]);
    await book.ask('ben', sim('Mina'), true, NOW);
    expect(await book.remove('ben', (await book.list('ben', NOW))[0].id)).toBeNull();
    expect(await list('ben')).toEqual([]);
  });

  it('shows the name somebody has now and their RP of this season', async () => {
    await befriend('ana', 'ben');
    db.db.prepare("UPDATE players SET display_name = 'Benno' WHERE id = 'ben'").run();
    db.db.prepare("INSERT INTO account_seasons(account_id, season, rp, progress, version, updated_ms) VALUES ('ben', 'S1', 340, '{}', 1, 1)").run();
    expect(await book.list('ana', NOW)).toMatchObject([{ person: { name: 'Benno', id: 'ben' }, rp: 340 }]);
  });

  it('knows nothing about an account that was deleted', async () => {
    await befriend('ana', 'ben');
    await befriend('cem', 'ana');
    await db.batch(forgetFriends(db, 'ana'));
    expect(rows(db.db, 'SELECT * FROM friends')).toEqual([]);
  });

  it('finds the same simulated player however the name is written', () => {
    expect(keyOfPerson(sim('MÍNA'))).toBe(keyOfPerson(sim('mína')));
  });
});

describe('how it stands between two friends', () => {
  const met = (over: object) => ({ hands: 10, won: 2, lost: 1, potBb: 40, potMine: true, ...over });
  const standing = async (id: string) => (await book.list(id, NOW)).map((r) => r.rivalry);

  it('is added up per account, once per booking, with the biggest pot of all', async () => {
    await book.ask('ana', person('ben'), false, NOW);
    await book.answer('ben', (await book.list('ben', NOW))[0].id, true, NOW);
    await book.meet('ana', 'h1', [{ account: 'ben', rivalry: met({}) }, { account: 'cem', rivalry: met({}) }]);
    await book.meet('ana', 'h1', [{ account: 'ben', rivalry: met({}) }]);
    expect(await standing('ana')).toEqual([met({})]);
    await book.meet('ana', 'h2', [{ account: 'ben', rivalry: met({ potBb: 90, potMine: false }) }]);
    await book.meet('ana', 'h3', [{ account: 'ben', rivalry: met({ potBb: 12 }) }]);
    expect(await standing('ana')).toEqual([{ hands: 30, won: 6, lost: 3, potBb: 90, potMine: false }]);
    expect(await standing('ben')).toEqual([{ hands: 0, won: 0, lost: 0, potBb: 0, potMine: false }]);
  });

  it('counts a simulated friend by name, and nobody who has not said yes', async () => {
    await book.ask('ana', sim('Mina'), false, NOW);
    await book.meet('ana', 'h1', [{ simulated: 'Mina', rivalry: met({}) }]);
    expect((await standing('ana'))[0].hands).toBe(0);
    db.db.exec(`UPDATE friends SET state = 'friend', answer_ms = NULL, answer = NULL`);
    await book.meet('ana', 'h2', [{ simulated: 'mina', rivalry: met({}) }]);
    expect((await standing('ana'))[0].hands).toBe(10);
  });
});
