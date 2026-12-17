import { describe, expect, it, vi } from 'vitest';
import { fetchMatchListing, formatMatchWait, matchPlayerId, matchStatusLine, requestMatchSeat, type MatchListing } from '../src/competitive/matchClient';

const listing = (over: Partial<MatchListing> = {}): MatchListing => ({
  tables: [{ roomCode: 'COMP-BASALT-MPAAAAAA', freeSeats: 2, players: 4, waitMs: 0 }],
  freeSeats: 2, existingWaitMs: 0, freshWaitMs: 8000, occupancyPct: 66.67, ...over,
});

describe('match client', () => {
  it('formats honest waits and never rounds a real wait down to "sofort"', () => {
    expect(formatMatchWait(0)).toBe('sofort');
    expect(formatMatchWait(1)).toBe('ca. 1 s');
    expect(formatMatchWait(8000)).toBe('ca. 8 s');
    expect(formatMatchWait(45_000)).toBe('ca. 45 s');
    expect(formatMatchWait(120_000)).toBe('ca. 2 min');
    expect(formatMatchWait(null)).toBe('offen');
  });

  it('says what each choice will do', () => {
    expect(matchStatusLine(listing(), 'existing')).toBe('2 freie Plätze · sofort');
    expect(matchStatusLine(listing({ freeSeats: 1 }), 'existing')).toBe('1 freier Platz · sofort');
    expect(matchStatusLine(listing(), 'fresh')).toBe('Neuer Tisch · erster Gegner ca. 8 s');
    expect(matchStatusLine(listing({ freshWaitMs: null }), 'fresh')).toBe('Neuer Tisch · Wartezeit offen');
    expect(matchStatusLine(listing({ freeSeats: 0, existingWaitMs: 45_000 }), 'existing')).toBe('Alle Tische voll · Platz nach der Hand ca. 45 s');
    expect(matchStatusLine(listing({ tables: [], freeSeats: 0 }), 'existing')).toBe('Noch kein Tisch offen · neuer Tisch ca. 8 s');
  });

  it('keeps one anonymous id per browser', () => {
    const store = new Map<string, string>();
    const s = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    const a = matchPlayerId(s);
    expect(a).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(matchPlayerId(s)).toBe(a);
  });

  it('treats 404, HTML and network errors as "matchmaking off"', async () => {
    const off = vi.fn(async () => new Response('{"error":"MATCHMAKING_OFF"}', { status: 404, headers: { 'Content-Type': 'application/json' } }));
    expect(await fetchMatchListing('basalt', off as unknown as typeof fetch)).toBeNull();
    const html = vi.fn(async () => new Response('<!doctype html>', { status: 200, headers: { 'Content-Type': 'text/html' } }));
    expect(await fetchMatchListing('basalt', html as unknown as typeof fetch)).toBeNull();
    const down = vi.fn(async () => { throw new Error('offline'); });
    expect(await requestMatchSeat({ tierId: 'basalt', rating: 0, preference: 'existing' }, down as unknown as typeof fetch)).toBeNull();
    const ok = vi.fn(async () => new Response(JSON.stringify(listing()), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    expect(await fetchMatchListing('basalt', ok as unknown as typeof fetch)).toMatchObject({ freeSeats: 2 });
  });
});

it('does not turn a 429 into a local table or an automatic buy-in', async () => {
  const blocked = async () => new Response(null, {status:429, headers:{'Retry-After':'14'}});
  const wait = vi.fn();
  expect(await fetchMatchListing('basalt', blocked, wait)).toBeNull();
  expect(wait).toHaveBeenCalledWith(14);
  expect(await requestMatchSeat({tierId:'basalt', rating:1200, preference:'existing'},blocked))
    .toEqual({status:'limited',seconds:14});
});
