import { describe, expect, it } from 'vitest';
import { todayRows } from '../src/social/todayRows';
import type { PlannedEvening } from '../shared/evening/types';
import type { Friend } from '../shared/social/types';

const friend = (name: string, presence: Friend['presence'], busy = false) => ({ id: name, name, presence, busy }) as Friend;
const nothing = { table: null, friends: [], progress: null, guest: false, hand: null, weekSeen: false, evening: null, now: Date.UTC(2026, 11, 25, 12) };

describe('Heute', () => {
  it('is empty when there is nothing', () => expect(todayRows(nothing)).toEqual([]));

  it('puts what cannot wait first: the table, the friends, the challenge, the hand of the week', () => {
    const rows = todayRows({
      ...nothing,
      table: { code: 'CLUB-ABC23', blinds: '5/10', seatsTaken: 3 },
      friends: [friend('Mina', 'online'), friend('Ola', 'offline'), friend('Kenji', 'online'), friend('Ben', 'online', true)],
      progress: { day: { id: 'win-three', count: 1 } },
      hand: { id: 'H', sentence: 'Mina blufft alle raus', by: 'Mina', sharedMs: 0, stickers: 2 },
    });
    expect(rows.map((r) => [r.text, r.way])).toEqual([
      ['Dein letzter Tisch läuft noch, 3 sind da', 'Hingehen'],
      ['Kenji und Mina sind online', 'Einladen'],
      ['Gewinne drei Hände', '+2 RP'],
      ['Hand der Woche: Mina blufft alle raus', 'Ansehen'],
    ]);
  });

  it('puts a friend who plays before the last table once nobody is there any more', () => {
    const friends = [{ ...friend('Mina', 'table'), plays: 'open' as const }];
    const ids = (seatsTaken: number) => todayRows({ ...nothing, friends, table: { code: 'CLUB-ABC23', blinds: '5/10', seatsTaken } }).map((r) => r.id);
    expect([ids(2), ids(0)]).toEqual([['table', 'watch'], ['watch', 'table']]);
  });

  it('puts a planned evening first and leads to its table when it begins', () => {
    const evening = { id: 'ABCDEFGH2345', code: 'CLUB-ABC23', startMs: nothing.now + 3600_000 } as PlannedEvening;
    expect(todayRows({ ...nothing, evening })[0]).toMatchObject({ text: expect.stringMatching(/^Pokerabend: Heute, \d\d:00 Uhr$/), way: 'Ansehen', goal: { path: '/abend/ABCDEFGH2345' } });
    expect(todayRows({ ...nothing, evening, now: evening.startMs })[0]).toMatchObject({ text: 'Dein Pokerabend beginnt', way: 'Zum Tisch', goal: { path: '/room/CLUB-ABC23' } });
  });

  it('leads to the own numbers once there are two weeks to compare', () => {
    const week = { hands: 100, won: 20, played: 30, showdowns: 10, showdownsWon: 5, folds: 10, goodFolds: 6 };
    const progress = { day: { id: 'win-three', count: 0 }, weeks: { last: week, before: week } };
    expect(todayRows({ ...nothing, progress })[0]).toEqual({ id: 'week', text: 'So hat sich dein Spiel verändert', way: 'Ansehen', goal: 'numbers' });
    expect(todayRows({ ...nothing, progress: { ...progress, weeks: null } })).toHaveLength(1);
    expect(todayRows({ ...nothing, progress, weekSeen: true })).toHaveLength(1);
  });

  it('offers to look on where friends play: straight to the table of one, to the list with more', () => {
    const plays = (name: string, at: Friend['plays']) => ({ ...friend(name, 'table'), plays: at });
    expect(todayRows({ ...nothing, friends: [plays('Mina', 'open'), friend('Li', 'table'), friend('Ben', 'online')] }).map(({ text, way, goal }) => [text, way, goal])).toEqual([
      ['Mina spielt gerade', 'Zuschauen', { watch: 'Mina' }],
      ['Ben ist online', 'Einladen', { view: 'freunde' }],
    ]);
    expect(todayRows({ ...nothing, friends: [plays('Mina', 'open'), plays('Jo', 'ranked')] })[0]).toMatchObject({ text: 'Jo und Mina spielen gerade', goal: { view: 'freunde' } });
  });

  it('names two friends and counts the rest', () => {
    const online = ['Ada', 'Ben', 'Cem', 'Dana'].map((n) => friend(n, 'online'));
    expect(todayRows({ ...nothing, friends: online })[0].text).toBe('Ada, Ben und 2 weitere sind online');
    expect(todayRows({ ...nothing, friends: online.slice(0, 3) })[0].text).toBe('Ada, Ben und Cem sind online');
    expect(todayRows({ ...nothing, friends: online.slice(0, 1) })[0].text).toBe('Ada ist online');
  });

  it('shows a guest the challenge of the day and an account when it is done', () => {
    expect(todayRows({ ...nothing, guest: true })).toHaveLength(1);
    expect(todayRows({ ...nothing, guest: true })[0].done).toBeUndefined();
    expect(todayRows({ ...nothing, progress: { day: { id: 'win-three', count: 3 } } })[0]).toMatchObject({ text: 'Tages-Challenge geschafft', way: '+2 RP', gain: true, done: true });
  });
});
