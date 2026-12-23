/** A Competitive table pays RP, so only the matchmaker can open one. An invented code opens nothing. */
import { expect, it, vi } from 'vitest';
import { sqliteRoomStorage } from './support/sqlite';

let code = '';

vi.mock('cloudflare:workers', () => ({ DurableObject: class {} }));
vi.mock('partyserver', () => ({
  getServerByName: vi.fn(),
  Server: class {
    name = code;
    constructor(public ctx: unknown, public env: unknown) {}
    getConnection() { return null; }
  },
}));
const file = '../worker/index.ts';
const { Main } = await import(file);

function storage() {
  const kv = new Map<string, unknown>();
  return { ...sqliteRoomStorage(), kv: { get: (k: string) => kv.get(k), put: (k: string, v: unknown) => kv.set(k, v) } };
}
const directory = { MatchDirectory: { idFromName: () => 1, get: () => ({ report: async () => {}, confirmed: async () => {} }) } };
const connection = () => ({ id: 'c1', send: vi.fn(), close: vi.fn() });

it.each(['COMP-BASALT-MRABCDEF', 'COMP-BASALT-MPABCDEF', 'COMP-BASALT-FRNDS'])('%s: turns a visitor away before the room exists, and lets people in once the matchmaker held a chair', async (name) => {
  code = name;
  const visit = { request: new Request(`https://unit.invalid/parties/main/${name}`) };
  const disk = storage();
  const main = new Main({ storage: disk, waitUntil: () => {} }, directory);
  const stranger = connection();
  await main.onConnect(stranger, visit);
  expect(JSON.parse(stranger.send.mock.calls[0]![0])).toMatchObject({ type: 'error', code: 'ROOM_NOT_FOUND' });
  expect(stranger.close).toHaveBeenCalledWith(1008, 'not opened by the matchmaker');
  expect(main.poker).toBeNull();

  expect(await main.mmHold({ reservationId: 'r1', playerId: 'p1', seatIndex: 0, expiresAt: Date.now() + 60_000 })).toBe(true);
  main.poker.table.dispose();
  // Also after a restart: the room remembers who opened it.
  const again = new Main({ storage: disk, waitUntil: () => {} }, directory);
  const guest = connection();
  await again.onConnect(guest, visit);
  expect(guest.close).not.toHaveBeenCalled();
  expect(again.poker).not.toBeNull();
  again.poker.table.dispose();
});
