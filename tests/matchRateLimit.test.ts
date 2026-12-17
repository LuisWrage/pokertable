import { expect, it } from 'vitest';
import { MatchRateLimit } from '../party/matchmaking/rateLimit';
import { sqliteRoomStorage } from './support/sqlite';

const ip = (s: string) => new Headers({ 'CF-Connecting-IP': s });
it('uses a rolling minute, survives eviction and ignores forwarded headers', () => {
  const { sql } = sqliteRoomStorage();
  const b = new MatchRateLimit(sql);
  for (let i=0; i<90; i++) expect(b.charge(ip('::1'), 59999+i)).toBe(0);
  const reopened = new MatchRateLimit(sql);
  const h = ip('::1');
  h.set('X-Forwarded-For', '8.8.8.8');
  expect(reopened.charge(h, 60099)).toBe(60);
  expect(reopened.charge(ip('::2'), 60099)).toBe(0);
  expect(reopened.charge(h, 119998)).toBe(1);
  expect(reopened.charge(h, 119999)).toBe(0);
  reopened.sweep(180000);
  expect(reopened.nextExpiry()).toBeNull();
});
it('limits rotating identities and repeated requests independently, even without CF headers', () => {
  const b = new MatchRateLimit(sqliteRoomStorage().sql);
  const h = new Headers();
  for (let i=0; i<6; i++) expect(b.charge(h, 0, 'user'+i)).toBe(0);
  expect(b.charge(h, 1, 'user6')).toBe(60);
  for (let i=0; i<24; i++) expect(b.charge(h, 100+i, 'user0')).toBe(0);
  expect(b.charge(h, 800, 'user1')).toBe(60);
  expect(b.charge(h, 800)).toBe(0);
  expect(b.charge(h, 60000, 'user6')).toBe(0);
});
