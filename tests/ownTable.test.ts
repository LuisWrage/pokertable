import { afterEach, describe, expect, it, vi } from 'vitest';
import { isUnknownTable, openOwnTable } from '../src/room/ownTable';
import { parseSetupFromJson, parseSetupFromQuery } from '../party/roomConfig';
import type { CreateParams } from '../src/room/roomSession';

const answer = (body: unknown, status = 200) =>
  vi.fn(async (_path: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

afterEach(() => { vi.unstubAllGlobals(); });

describe('opening a table before its link is shown', () => {
  const rules: CreateParams = { creator: 'K7P2QXK7P2QXK7P2', sb: 25, bb: 50, stack: 5000, timer: 40, seats: 4, visibility: 'private', pw: 'pizza' };

  it('sends the server every rule in a form it understands', async () => {
    const f = answer({}, 201);
    vi.stubGlobal('fetch', f);
    await openOwnTable('CLUB-AAAAA', rules);
    expect(f).toHaveBeenCalledOnce();
    const [path, init] = f.mock.calls[0]!;
    expect(path).toBe('/parties/main/CLUB-AAAAA');
    expect(init?.method).toBe('POST');
    expect(parseSetupFromJson(JSON.parse(String(init?.body)))).toMatchObject({
      smallBlind: 25, bigBlind: 50, startingStack: 5000, turnTimerSec: 40, maxSeats: 4, password: 'pizza', visibility: 'private', creatorKey: rules.creator,
    });
  });

  it('does not fail without a server: the rules also travel with the first connection', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    await expect(openOwnTable('CLUB-AAAAA', rules)).resolves.toBeUndefined();
    expect(parseSetupFromQuery({ sb: '25', bb: '50', creator: rules.creator })).toMatchObject({ creatorKey: rules.creator });
  });
});

describe('asking for a table by its code', () => {
  it('knows a table nobody opened', async () => {
    vi.stubGlobal('fetch', answer({ configured: false, seatsTaken: 0 }));
    expect(await isUnknownTable('CLUB-WRONG')).toBe(true);
  });

  it.each([
    ['an opened table', answer({ configured: true, seatsTaken: 0 })],
    ['a table somebody sits at', answer({ configured: false, seatsTaken: 2 })],
    ['a Competitive table, which gives no answer', answer({ error: 'NOT_FOUND' }, 404)],
    ['a server that is down', answer({}, 503)],
  ])('lets the player through to %s', async (_what, f) => {
    vi.stubGlobal('fetch', f);
    expect(await isUnknownTable('CLUB-AAAAA')).toBe(false);
  });
});
