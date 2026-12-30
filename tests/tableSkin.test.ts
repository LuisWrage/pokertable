import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PokerTable } from '../party/pokerTable';
import { buildRoomConfig, parseSetupFromJson, type SavedSetup, type SetupStore } from '../party/roomConfig';
import { tableSkinFor, DEFAULT_SETUP } from '../src/components/lobby/tableSetup';
import { catalog } from '../shared/config/catalog.config';
import { DEFAULT_TABLE_SKIN, equipState, sanitizeLoadout, TABLE_SKIN_IDS, tableArt, tableLoadout, tableSkinOrDefault } from '../shared/cosmetics/loadout';
import type { ClientMessage, ServerMessage } from '../shared/types/protocol';

const RULES = { sb: 5, bb: 10, stack: 1000, timer: 25, seats: 6 };
const GREEN = 'table_heritage_green';
const BORDEAUX = 'table_heritage_bordeaux';

/** One room; every `open()` is the same room after a server restart. */
function room(roomCode = 'CLUB-SKIN2') {
  let saved: string | null = null;
  const setupStore: SetupStore = { load: () => (saved ? (JSON.parse(saved) as SavedSetup) : null), save: (s) => { saved = JSON.stringify(s); } };
  return () => {
    const inbox = new Map<string, ServerMessage[]>();
    const table = new PokerTable({ roomCode, setupStore, transport: { send: (conn, msg) => { inbox.set(conn, [...(inbox.get(conn) ?? []), msg]); } } });
    const skin = (conn: string) => (inbox.get(conn) ?? []).flatMap((m) => (m.type === 'state:sync' ? [(m.state).config.tableSkinId] : [])).at(-1);
    const send = (conn: string, msg: ClientMessage) => table.handleRaw(conn, JSON.stringify(msg));
    return { table, skin, send };
  };
}
const configure = (t: PokerTable, more: object) => t.configure(parseSetupFromJson({ ...RULES, ...more })!);

describe('the table skin of a table somebody made', () => {
  it('is the one of its creator for players and watchers, whatever they wear themselves', async () => {
    const t = room()();
    await configure(t.table, { skin: GREEN });
    await t.table.connect('creator');
    await t.table.connect('friend');
    await t.table.connect('watcher');
    await t.send('friend', { type: 'seat:join', seatIndex: 1, name: 'Freund', loadout: {} });
    for (const c of ['creator', 'friend', 'watcher']) expect(t.skin(c)).toBe(GREEN);
    t.table.dispose();
  });

  it('can be any table of the shelf', async () => {
    for (const skin of [GREEN, BORDEAUX]) {
      const t = room()();
      await configure(t.table, { skin });
      await t.table.connect('friend');
      expect(t.skin('friend')).toBe(skin);
      t.table.dispose();
    }
  });

  it('comes with the first connection of the creator too', async () => {
    const t = room()();
    await t.table.connect('creator', { sb: '5', bb: '10', stack: '1000', timer: '25', seats: '6', skin: GREEN });
    expect(t.skin('creator')).toBe(GREEN);
    t.table.dispose();
  });

  it('stays when the creator changes the look, leaves, or the server restarts', async () => {
    const open = room();
    const t = open();
    await configure(t.table, { skin: GREEN });
    await t.table.connect('creator');
    await t.table.connect('friend');
    await t.send('creator', { type: 'seat:join', seatIndex: 0, name: 'Luis', loadout: { tableSkin: GREEN } });
    await t.send('creator', { type: 'cosmetics:equip', loadout: {} });
    await t.send('creator', { type: 'seat:leave' });
    await t.table.disconnect('creator');
    expect(t.skin('friend')).toBe(GREEN);
    // Nobody can lay another one over it later.
    expect(await configure(t.table, {})).toBe(false);
    t.table.dispose();
    const later = open();
    await later.table.connect('friend');
    expect(later.skin('friend')).toBe(GREEN);
    later.table.dispose();
  });

  it('falls back to the house table without a word when the id is unknown or not a table', async () => {
    for (const skin of ['table_gold_9000', 'table_urushi_red', 'deck_kitsune', 7, null, undefined]) {
      const t = room()();
      expect(await configure(t.table, { skin })).toBe(true);
      await t.table.connect('friend');
      expect(t.skin('friend')).toBeUndefined();
      t.table.dispose();
    }
  });

  it('lies under a public table of its creator as well', async () => {
    const own = room()();
    await configure(own.table, { skin: GREEN, vis: 'public' });
    await own.table.connect('stranger');
    expect(own.skin('stranger')).toBe(GREEN);
    own.table.dispose();
  });

  it('is never used in the built-in rounds and at Competitive tables', async () => {
    for (const code of ['CASUAL-A27001CB', 'INTRO-A27001CB', 'COMP-BASALT-7K2PQ']) {
      const t = room(code)();
      await t.table.connect('friend', { sb: '5', bb: '10', stack: '1000', timer: '25', seats: '6', skin: GREEN });
      expect(t.skin('friend')).toBeUndefined();
      t.table.dispose();
    }
  });
});

describe('a table skin nobody may use (any more)', () => {
  afterEach(() => { vi.doUnmock('../shared/cosmetics/loadout'); vi.resetModules(); });
  it('is refused by the server, not only by the page', async () => {
    vi.resetModules();
    vi.doMock('../shared/cosmetics/loadout', async (load) => ({ ...(await load<object>()), tableSkinOrDefault: () => DEFAULT_TABLE_SKIN }));
    const { buildRoomConfig: build } = await import('../party/roomConfig');
    expect(build('CLUB-SKIN2', { tableSkinId: GREEN }).tableSkinId).toBeUndefined();
    expect(buildRoomConfig('CLUB-SKIN2', { tableSkinId: GREEN }).tableSkinId).toBe(GREEN);
  });
});

describe('table skins in the catalog', () => {
  it('are the free house table, Heritage Grün and Heritage Bordeaux for 1,99 € each, nothing that is only planned', () => {
    expect(catalog.filter((i) => i.category === 'table_skin').map((i) => [i.id, i.priceCents])).toEqual([[DEFAULT_TABLE_SKIN, 0], [GREEN, 199], [BORDEAUX, 199]]);
    expect(equipState(DEFAULT_TABLE_SKIN)).toBe('free');
    expect(TABLE_SKIN_IDS).toEqual(catalog.filter((i) => i.category === 'table_skin').map((i) => i.id));
  });

  it('have their pictures, all with the exact measures and outline of the house table', () => {
    const size = (src: string) => {
      const b = readFileSync(resolve('public', src.slice(1)));
      const kind = b.toString('latin1', 12, 16);
      if (kind === 'VP8X') return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
      if (kind === 'VP8L') { const n = b.readUInt32LE(21); return [(n & 0x3fff) + 1, ((n >> 14) & 0x3fff) + 1]; }
      return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
    };
    const house = tableArt(undefined);
    for (const id of TABLE_SKIN_IDS) {
      const art = tableArt(id);
      for (const key of ['full', 'top', 'mid', 'bottom'] as const) {
        expect(existsSync(resolve('public', art[key].slice(1)))).toBe(true);
        expect(size(art[key])).toEqual(size(house[key]));
        if (key !== 'full') expect(size(art[key].replace('.webp', '-3x.webp'))).toEqual(size(house[key]).map((n) => n * 1.4));
      }
    }
  });
});

describe('the equipped table skin', () => {
  it('is kept in the loadout, stays away from the seat, and the house table is simply nothing', () => {
    expect(sanitizeLoadout({ tableSkin: GREEN })).toEqual({ tableSkin: GREEN });
    expect(sanitizeLoadout({ tableSkin: DEFAULT_TABLE_SKIN })).toEqual({});
    expect(sanitizeLoadout({ tableSkin: 'table_urushi_red' })).toEqual({});
    expect(tableLoadout({ tableSkin: GREEN, deck: 'deck_kitsune' })).toEqual({ deck: 'deck_kitsune' });
    expect(tableSkinOrDefault(GREEN)).toBe(GREEN);
  });

  it('is preselected for a private and a public table and can be changed there', () => {
    expect(tableSkinFor(DEFAULT_SETUP, undefined)).toBe(DEFAULT_TABLE_SKIN);
    expect(tableSkinFor(DEFAULT_SETUP, GREEN)).toBe(GREEN);
    expect(tableSkinFor({ ...DEFAULT_SETUP, tableSkin: DEFAULT_TABLE_SKIN }, GREEN)).toBe(DEFAULT_TABLE_SKIN);
    expect(tableSkinFor({ ...DEFAULT_SETUP, isPublic: true }, GREEN)).toBe(GREEN);
  });
});
