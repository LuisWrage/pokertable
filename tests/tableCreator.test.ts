import { describe, expect, it } from 'vitest';
import { PokerTable } from '../party/pokerTable';
import { parseSetupFromJson, type SavedSetup, type SetupStore } from '../party/roomConfig';
import type { ClientMessage, PublicTableState, ServerMessage } from '../shared/types/protocol';

const CREATOR = 'K7P2QXK7P2QXK7P2';
const RULES = { sb: 25, bb: 50, stack: 5000, timer: 40, seats: 4, pw: 'pizza', creator: CREATOR };
/** What the creator's browser sends along when it connects. */
const AS_CREATOR = { sb: '25', bb: '50', stack: '5000', timer: '40', seats: '4', pw: 'pizza', creator: CREATOR };

/** One room; every `open()` is the same room after a server restart. */
function room() {
  let saved: string | null = null;
  const setupStore: SetupStore = { load: () => (saved ? (JSON.parse(saved) as SavedSetup) : null), save: (s) => { saved = JSON.stringify(s); } };
  return () => {
    const inbox = new Map<string, ServerMessage[]>();
    const table = new PokerTable({
      roomCode: 'CLUB-FRIEN', setupStore,
      transport: { send: (conn, msg) => { inbox.set(conn, [...(inbox.get(conn) ?? []), msg]); } },
    });
    const state = (conn: string): PublicTableState | undefined =>
      (inbox.get(conn) ?? []).flatMap((m) => (m.type === 'state:sync' ? [m.state] : [])).at(-1);
    return {
      table, inbox, state,
      sit: (conn: string, name: string, seatIndex: number) =>
        table.handleRaw(conn, JSON.stringify({ type: 'seat:join', seatIndex, name } satisfies ClientMessage)),
      host: (conn: string) => state(conn)?.seats.find((s) => s?.isHost)?.name ?? null,
    };
  };
}

describe('a friend is faster than the creator of the table', () => {
  it('finds the rules and the password, and makes room as host when the creator sits down', async () => {
    const t = room()();
    expect(await t.table.configure(parseSetupFromJson(RULES)!)).toBe(true);
    await t.table.connect('stranger');
    expect(t.state('stranger')).toBeUndefined();
    await t.table.connect('friend', { pw: 'pizza' });
    expect(t.state('friend')?.config).toMatchObject({ smallBlind: 25, bigBlind: 50, maxSeats: 4, startingStack: 5000 });
    await t.sit('friend', 'Freund', 0);
    expect(t.host('friend')).toBe('Freund');

    await t.table.connect('creator', AS_CREATOR);
    expect(t.host('creator')).toBe('Freund');
    await t.sit('creator', 'Luis', 1);
    expect(t.host('creator')).toBe('Luis');
    t.table.dispose();
  });

  it('keeps the host free while the creator is there but still stands', async () => {
    const t = room()();
    await t.table.configure(parseSetupFromJson(RULES)!);
    await t.table.connect('creator', AS_CREATOR);
    await t.table.connect('friend', { pw: 'pizza' });
    await t.sit('friend', 'Freund', 0);
    expect(t.host('friend')).toBeNull();
    await t.sit('creator', 'Luis', 1);
    expect(t.host('friend')).toBe('Luis');
    t.table.dispose();
  });

  it('takes the host from nobody a second time', async () => {
    const t = room()();
    await t.table.configure(parseSetupFromJson(RULES)!);
    await t.table.connect('creator', AS_CREATOR);
    await t.sit('creator', 'Luis', 0);
    await t.table.connect('friend', { pw: 'pizza' });
    await t.sit('friend', 'Freund', 1);
    await t.table.handleRaw('creator', JSON.stringify({ type: 'seat:leave' }));
    expect(t.host('friend')).toBe('Freund');
    await t.table.connect('creator-2', AS_CREATOR);
    await t.sit('creator-2', 'Luis', 0);
    expect(t.host('friend')).toBe('Freund');
    t.table.dispose();
  });

  it('knows the creator again after a server restart', async () => {
    const open = room();
    const before = open();
    await before.table.configure(parseSetupFromJson(RULES)!);
    before.table.dispose();
    const after = open();
    await after.table.connect('friend', { pw: 'pizza' });
    await after.sit('friend', 'Freund', 0);
    await after.table.connect('creator', AS_CREATOR);
    await after.sit('creator', 'Luis', 1);
    expect(after.host('friend')).toBe('Luis');
    after.table.dispose();
  });
});

describe('the key of the creator', () => {
  it('is no use when it is wrong', async () => {
    const t = room()();
    await t.table.configure(parseSetupFromJson(RULES)!);
    await t.table.connect('friend', { pw: 'pizza' });
    await t.sit('friend', 'Freund', 0);
    await t.table.connect('liar', { ...AS_CREATOR, creator: 'AAAAAAAAAAAAAAAA' });
    await t.sit('liar', 'Luis', 1);
    expect(t.host('friend')).toBe('Freund');
    t.table.dispose();
  });

  it('never leaves the server', async () => {
    const t = room()();
    await t.table.configure(parseSetupFromJson(RULES)!);
    await t.table.connect('creator', AS_CREATOR);
    await t.sit('creator', 'Luis', 0);
    expect(JSON.stringify([...t.inbox.values()])).not.toContain(CREATOR);
    expect(JSON.stringify(t.table.getRoomInfo())).not.toContain(CREATOR);
    t.table.dispose();
  });
});

describe('a party that arrives together', () => {
  it('finds a chair for everybody although all of them reach for the same one', async () => {
    const t = room()();
    await t.table.configure(parseSetupFromJson(RULES)!);
    const come = async (conn: string, anySeat: boolean) => {
      await t.table.connect(conn, { pw: 'pizza' });
      return t.table.handleRaw(conn, JSON.stringify({ type: 'seat:join', seatIndex: 2, name: conn, anySeat }));
    };
    await Promise.all(['ana', 'ben', 'cem'].map((conn) => come(conn, true)));
    expect(t.state('ana')!.seats.map((s) => s?.name)).toEqual(['cem', undefined, 'ana', 'ben']);
    // Somebody who picked this very chair is told that it is gone.
    await come('dora', false);
    expect((t.inbox.get('dora') ?? []).flatMap((m) => (m.type === 'error' ? [m.code] : []))).toEqual(['SEAT_TAKEN']);
    t.table.dispose();
  });
});
