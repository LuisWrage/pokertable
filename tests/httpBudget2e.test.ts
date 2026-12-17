import { expect, it, vi } from 'vitest';
import { sqliteRoomStorage } from './support/sqlite';

vi.mock('cloudflare:workers', () => ({ DurableObject: class { constructor(public ctx: unknown) {} } }));
vi.mock('partyserver', () => ({ getServerByName: async () => ({
  mmFreeSeats: async () => [0,1,2,3,4,5], mmHold: async () => true,
}) }));

it('checks 90+1 list requests and 6+1 identities in the actual directory without sockets', async () => {
  const path = '../worker/matchDirectory.ts';
  const { MatchDirectory } = await import(path);
  const dir = new MatchDirectory({ storage: { ...sqliteRoomStorage(), setAlarm: vi.fn() }, waitUntil: vi.fn() }, {});
  const call = (ip: string, id?: string) => dir.fetch(new Request('https://unit.invalid/api/match/' +
    (id ? 'request' : 'list?pool=practice&tier=basalt'), {
      headers: { 'CF-Connecting-IP': ip },
      ...(id ? {method:'POST', body:JSON.stringify({playerId:id, pool:'practice', tier:'basalt', rating:1200})} : {}),
    }));
  for (let i=0;i<90;i++) expect((await call('192.0.2.1')).status).toBe(200);
  const blocked = await call('192.0.2.1');
  expect(blocked.status).toBe(429);
  expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThan(0);
  expect(blocked.headers.get('Cache-Control')).toBe('no-store');
  expect((await call('192.0.2.2')).status).toBe(200);
  for (let i=0;i<6;i++) expect((await call('192.0.2.2','player_0'+i)).status).toBe(200);
  expect((await call('192.0.2.2','player_06')).status).toBe(429);
});
