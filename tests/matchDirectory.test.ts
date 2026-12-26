/** Where the directory says simulated players sit, and the round it opens for one of them. */
import { expect, it, vi } from 'vitest';
import { sqliteRoomStorage } from './support/sqlite';

vi.mock('cloudflare:workers', () => ({ DurableObject: class { constructor(public ctx: unknown) {} } }));
vi.mock('partyserver', () => ({ getServerByName: async () => ({}) }));
vi.mock('../party/social/persona', async (real) => ({ ...(await real<object>()), presenceOf: (name: string) => (name === 'Mina' ? 'table' : 'online') }));

const path = '../worker/matchDirectory.ts';
async function directory() {
  const { MatchDirectory } = await import(path);
  const kept = new Map<string, unknown>();
  return new MatchDirectory({ storage: { ...sqliteRoomStorage(), get: async (k: string) => kept.get(k), put: async (k: string, v: unknown) => void kept.set(k, v), setAlarm: vi.fn() }, waitUntil: vi.fn() }, {});
}

it('lets friends look on at public tables only', async () => {
  const dir = await directory();
  const plays = async (name: string) => (await dir.whereabouts([name]))[0].plays;
  expect([await plays('Mina'), await plays('Kenji')]).toEqual(['open', null]);
  const sits: Array<[string, string | null]> = [['CASUAL-ABCDEFGH', 'open'], ['COMP-BASALT-MP234567', 'ranked'], ['INTRO-ABCDEFGH', null], ['CLUB-ABCDE', null], ['PARTY-1', null]];
  for (const [room, expected] of sits) {
    await dir.renewRegulars(room, ['Kenji']);
    expect([room, await plays('Kenji')]).toEqual([room, expected]);
    await dir.releaseRegulars(room, ['Kenji']);
  }
  // A table a player opened to everybody reports itself. A private one never does.
  await dir.casualReport('CLUB-ABCDE', { watching: 1, occupied: 1, running: true });
  await dir.renewRegulars('CLUB-ABCDE', ['Kenji']);
  expect(await plays('Kenji')).toBe('open');
});

it('opens one round for whoever plays without a room', async () => {
  const dir = await directory();
  const code = await dir.openRound('Mina', null);
  expect(code).toMatch(/^CASUAL-[A-Z0-9]{8}$/);
  expect((await dir.whereabouts(['Mina']))[0]).toEqual({ holder: code, presence: 'table', plays: 'open' });
  // Somebody else was faster: the name does not sit at two tables.
  expect(await dir.openRound('Mina', null)).toBeNull();
  const next = await dir.openRound('Mina', code);
  expect(next).not.toBe(code);
  expect((await dir.whereabouts(['Mina']))[0].holder).toBe(next);
});
