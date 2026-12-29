import { describe, expect, it, vi } from 'vitest';
import { fetchMatchListing, formatMatchWait, matchPlayerId, matchStatusLine, requestMatchSeat, type MatchListing } from '../src/competitive/matchClient';

const listing = (over: Partial<MatchListing> = {}): MatchListing => ({
  tables: [{ roomCode: 'COMP-BASALT-MPAAAAAA', freeSeats: 2, players: 4, humans: 1, waitMs: 0 }],
  freeSeats: 2, existingWaitMs: 0, freshWaitMs: 8000, occupancyPct: 66.67, ...over,
});

describe('match client', () => {
  it('formats honest waits and never rounds a real one down to nothing', () => {
    expect(formatMatchWait(1)).toBe('ca. 1 s');
    expect(formatMatchWait(8000)).toBe('ca. 8 s');
    expect(formatMatchWait(45_000)).toBe('ca. 45 s');
    expect(formatMatchWait(120_000)).toBe('ca. 2 min');
  });

  it('says what each choice will do', () => {
    expect(matchStatusLine(listing(), 'existing')).toBe('2 Plätze sind frei. Du sitzt sofort.');
    expect(matchStatusLine(listing({ freeSeats: 1 }), 'existing')).toBe('1 Platz ist frei. Du sitzt sofort.');
    expect(matchStatusLine(listing({ existingWaitMs: 12_000 }), 'existing')).toBe('2 Plätze sind frei, ca. 12 s.');
    expect(matchStatusLine(listing({ existingWaitMs: null }), 'existing')).toBe('2 Plätze sind frei.');
    expect(matchStatusLine(listing(), 'fresh')).toBe('Neuer Tisch. Der erste Gegner kommt nach ca. 8 s.');
    expect(matchStatusLine(listing({ freshWaitMs: null }), 'fresh')).toBe('Neuer Tisch.');
    expect(matchStatusLine(listing({ freeSeats: 0, existingWaitMs: 45_000 }), 'existing')).toBe('Alles voll. Nach der Hand wird ein Platz frei, ca. 45 s.');
    expect(matchStatusLine(listing({ tables: [], freeSeats: 0 }), 'existing')).toBe('Noch niemand da. Der erste Gegner kommt nach ca. 8 s.');
  });

  it('knows a spare table nobody sits at from a full one, and a full one without a chair to give', () => {
    const table = { roomCode: 'COMP-BASALT-MPAAAAAA', freeSeats: 6, players: 0, humans: 0, waitMs: 0 };
    expect(matchStatusLine(listing({ freeSeats: 0, tables: [table] }), 'existing')).toBe('Noch niemand da. Der erste Gegner kommt nach ca. 8 s.');
    expect(matchStatusLine(listing({ freeSeats: 0, tables: [{ ...table, freeSeats: 0, players: 6, humans: 6 }] }), 'existing')).toBe('Alles voll. Du bekommst einen neuen Tisch.');
  });

  it('keeps one anonymous id per browser', () => {
    const store = new Map<string, string>();
    const s = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    const a = matchPlayerId(s);
    expect(a).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(matchPlayerId(s)).toBe(a);
  });

});

const answering = (res: () => Response | Promise<Response>) => ({ f: vi.fn(async () => res()) as unknown as typeof fetch });
const asJson = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const page = () => new Response('<!doctype html>', { status: 200, headers: { 'Content-Type': 'text/html' } });
const wish = { tierId: 'basalt', rating: 1200, preference: 'existing' } as const;

describe('a server without a matchmaker is not the same as one that does not answer', () => {
  it('404 or the page itself: there is no matchmaker', async () => {
    for (const answer of [() => asJson({ error: 'MATCHMAKING_OFF' }, 404), page]) {
      expect(await fetchMatchListing('basalt', answering(answer))).toEqual({ status: 'off' });
      expect(await requestMatchSeat(wish, answering(answer))).toEqual({ status: 'off' });
    }
  });

  it('offline, a server error or a senseless answer: nobody is seated, it can be asked again', async () => {
    const offline = () => Promise.reject(new Error('offline'));
    for (const answer of [offline, () => asJson({ error: 'SERVER_ERROR' }, 500), () => asJson({ error: 'BAD_REQUEST' }, 400), () => asJson({ status: 'rejected' }), () => asJson(null)]) {
      expect(await fetchMatchListing('basalt', answering(answer))).toEqual({ status: 'unreachable' });
      expect(await requestMatchSeat(wish, answering(answer))).toEqual({ status: 'unreachable' });
    }
  });

  it('429: the pause the server asks for', async () => {
    const limited = () => new Response(null, { status: 429, headers: { 'Retry-After': '14' } });
    expect(await fetchMatchListing('basalt', answering(limited))).toEqual({ status: 'limited', seconds: 14 });
    expect(await requestMatchSeat(wish, answering(limited))).toEqual({ status: 'limited', seconds: 14 });
  });

  it('passes a listing and a held seat on', async () => {
    expect(await fetchMatchListing('basalt', answering(() => asJson(listing())))).toEqual({ status: 'open', listing: listing() });
    const held = { status: 'reserved', reservationId: 'r1', roomCode: 'COMP-BASALT-MPAAAAAA', seatIndex: 1, expiresAt: 1, waitMs: 0, fresh: false };
    expect(await requestMatchSeat(wish, answering(() => asJson(held)))).toEqual(held);
  });

  it('gives up on an answer that never comes', async () => {
    vi.useFakeTimers();
    const silent = { f: ((_: string, init: RequestInit) => new Promise((_ok, no) => init.signal!.addEventListener('abort', () => no(new Error('aborted'))))) as unknown as typeof fetch };
    const answer = requestMatchSeat(wish, silent);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await answer).toEqual({ status: 'unreachable' });
    vi.useRealTimers();
  });
});
