import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sqliteRoomStorage } from './support/sqlite';
import { MATCH_LIMITS } from '../party/matchmaking/rateLimit';

// Keep the Worker runtime types in its own tsconfig. No network, mock just the DO host and RPC port.
vi.mock('cloudflare:workers', () => ({
  DurableObject: class { constructor(public ctx: unknown) {} },
}));
const rpc = vi.hoisted(() => ({
  mmFreeSeats: vi.fn(async () => [0,1,2,3,4,5]),
  mmHold: vi.fn(async () => true),
  mmRelease: vi.fn(async () => {}),
}));
vi.mock('partyserver', () => ({ getServerByName: async () => rpc }));

type Directory = { fetch(r: Request): Promise<Response>; alarm(): Promise<void> };
async function setup() {
  const path = '../worker/matchDirectory.ts';
  const module = await import(path) as { MatchDirectory: new (ctx: unknown, env: unknown) => Directory };
  const ctx = { storage: { ...sqliteRoomStorage(), setAlarm: vi.fn(async () => {}) }, waitUntil: vi.fn() };
  const open = () => new module.MatchDirectory(ctx, {});
  return { ctx, open, directory: open() };
}

function req(path: string, ip='192.0.2.1', playerId?: string) {
  return new Request('https://test.invalid/api/match/' + path, {
    headers: {'CF-Connecting-IP':ip},
    ...(playerId ? {method:'POST', body:JSON.stringify({playerId, pool:'practice', tier:'basalt', rating:1200})} : {}),
  });
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
});
afterEach(() => { vi.useRealTimers(); });

it('enforces a shared HTTP budget for list, request, cancel and invalid routes before allocating seats', async () => {
  const { directory, open } = await setup();
  const list = 'list?pool=practice&tier=basalt';
  for (let i=0;i<MATCH_LIMITS.all-1;i++) expect((await directory.fetch(req(list))).status).toBe(200);
  expect((await directory.fetch(req('cancel',undefined,'player_01'))).status).toBe(200);
  const reopened = open();
  for (const path of ['request','cancel','other']) {
    const blocked = await reopened.fetch(req(path,undefined,'player_01'));
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('Retry-After')).toBe('60');
    expect(blocked.headers.get('Cache-Control')).toBe('no-store');
    expect(await blocked.json()).toEqual({error:'RATE_LIMITED'});
  }
  expect(rpc.mmHold).not.toHaveBeenCalled();
  expect((await reopened.fetch(req(list,'192.0.2.2'))).status).toBe(200);
  vi.setSystemTime(1_060_000);
  await reopened.alarm();
  expect((await reopened.fetch(req(list))).status).toBe(200);
});

it('serializes double clicks, rejects rotating identities before RPC and permits a cancellation', async () => {
  const {directory} = await setup();
  const request = (id: number) => directory.fetch(req('request',undefined,'player_0'+id));
  const duplicate = await Promise.all([request(0),request(0)]);
  const [a,b] = await Promise.all(duplicate.map(r=>r.json()));
  expect(a).toMatchObject({status:'reserved'});
  expect(b).toEqual(a);
  expect(rpc.mmHold).toHaveBeenCalledTimes(1);
  for (let i=1;i<MATCH_LIMITS.identities;i++) expect((await request(i)).status).toBe(200);
  expect((await request(9)).status).toBe(429);
  expect(rpc.mmHold).toHaveBeenCalledTimes(MATCH_LIMITS.identities);
  expect((await directory.fetch(req('cancel',undefined,'player_00'))).status).toBe(200);
  expect(rpc.mmRelease).toHaveBeenCalledTimes(1);
});
