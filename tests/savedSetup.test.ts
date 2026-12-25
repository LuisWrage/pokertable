import { describe, expect, it } from 'vitest';
import { PokerTable } from '../party/pokerTable';
import type { SavedSetup, SetupStore } from '../party/roomConfig';
import type { ClientMessage, ServerMessage } from '../shared/types/protocol';

/** Storage of one room; every `open()` is the same room after a server restart. */
function room(code = 'CLUB-SAVED') {
  let saved: string | null = null;
  let writes = 0;
  const setupStore: SetupStore = {
    load: () => (saved ? (JSON.parse(saved) as SavedSetup) : null),
    save: (s) => { saved = JSON.stringify(s); writes += 1; },
  };
  const open = () => {
    const inbox = new Map<string, ServerMessage[]>();
    const table = new PokerTable({
      roomCode: code, setupStore,
      transport: { send: (conn, msg) => { inbox.set(conn, [...(inbox.get(conn) ?? []), msg]); } },
    });
    return {
      table,
      send: (conn: string, msg: ClientMessage) => table.handleRaw(conn, JSON.stringify(msg)),
      errors: (conn: string) => (inbox.get(conn) ?? []).flatMap(m => (m.type === 'error' ? [m.code] : [])),
      synced: (conn: string) => (inbox.get(conn) ?? []).some(m => m.type === 'state:sync'),
    };
  };
  return { open, writes: () => writes };
}

const SETUP = { sb: '25', bb: '50', stack: '5000', timer: '40', seats: '4' };

describe('a table made by a player after a server restart', () => {
  it('keeps its password and rules, whoever comes back first', async () => {
    const r = room();
    const before = r.open();
    await before.table.connect('host', { ...SETUP, pw: 'pizza' });
    await before.send('host', { type: 'seat:join', seatIndex: 0, name: 'Anna' });
    await before.send('host', { type: 'admin:updateBlinds', smallBlind: 100, bigBlind: 200 });
    before.table.dispose();

    const after = r.open();
    await after.table.connect('stranger');
    expect(after.errors('stranger')).toEqual(['PASSWORD_REQUIRED']);
    expect(after.synced('stranger')).toBe(false);
    await after.table.connect('host', { ...SETUP, pw: 'pizza' });
    expect(after.synced('host')).toBe(true);
    expect(after.table.getRoomInfo()).toMatchObject({
      configured: true, hasPassword: true, maxSeats: 4, smallBlind: 100, bigBlind: 200, startingStack: 5000, turnTimerSec: 40, seatsTaken: 0,
    });
    after.table.dispose();
  });

  it('keeps being public and keeps its invite key', async () => {
    const r = room('CLUB-OPEN5');
    const before = r.open();
    await before.table.connect('host', { ...SETUP, seats: '2', vis: 'public', inv: 'ABC234' });
    before.table.dispose();
    const after = r.open();
    for (const [i, c] of ['s1', 's2', 'late', 'friend'].entries()) {
      await after.table.connect(c, c === 'friend' ? { inv: 'ABC234' } : {});
      await after.send(c, { type: 'seat:join', seatIndex: i % 2, name: c });
    }
    // Two strangers fill the table: another stranger is turned away, the invited friend gets a chair.
    expect(after.errors('late')).toContain('TABLE_FULL');
    expect(after.errors('friend')).not.toContain('TABLE_FULL');
    after.table.dispose();
  });

  it('writes nothing for a room somebody only looks at', async () => {
    const r = room();
    const t = r.open();
    await t.table.connect('visitor');
    await t.send('visitor', { type: 'seat:join', seatIndex: 0, name: 'Carl' });
    await t.send('visitor', { type: 'admin:updateBlinds', smallBlind: 100, bigBlind: 200 });
    expect(r.writes()).toBe(0);
    t.table.dispose();
  });
});
