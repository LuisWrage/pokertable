import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { PokerTable } from '../party/pokerTable';
import { parseClientMessage } from '../party/clientMessages';
import { createCasualEconomyAdapter } from '../src/engine/economyHooks';
import { catalog } from '../src/config/catalog.config';
import { DECK_BACK_SRC, DECK_IDS, FRAME_IDS, canEquip, equipState, sanitizeLoadout } from '../src/cosmetics/loadout';
import type { ClientMessage, PublicTableState, ServerMessage } from '../src/types/protocol';

describe('equip rules (no purchases yet)', () => {
  it('base items are free, finished purchasable items open in the preview, pass items stay locked', () => {
    expect(equipState('emote_nod')).toBe('free');
    expect(equipState('frame_bamboo')).toBe('preview');
    expect(equipState('deck_kintsugi')).toBe('preview');
    expect(equipState('frame_weekpass_gold')).toBe('earned');
    expect(equipState('badge_season_01')).toBe('earned');
    expect(equipState('bg_kyoto_night')).toBe('soon');
    expect(equipState('nope')).toBe('soon');
  });

  it('every equippable id exists in the catalog and every deck has its card back on disk', () => {
    const ids = new Set(catalog.map((i) => i.id));
    for (const id of [...FRAME_IDS, ...DECK_IDS]) expect(ids.has(id), id).toBe(true);
    for (const src of Object.values(DECK_BACK_SRC)) expect(existsSync(resolve('public', `.${src}`)), src).toBe(true);
  });

  it('drops unknown, locked and wrongly slotted items', () => {
    expect(sanitizeLoadout({ frame: 'frame_bamboo', deck: 'deck_washi_minimal' })).toEqual({ frame: 'frame_bamboo', deck: 'deck_washi_minimal' });
    expect(sanitizeLoadout({ frame: 'frame_weekpass_gold' })).toEqual({});
    expect(sanitizeLoadout({ frame: 'deck_kintsugi', deck: 'frame_bamboo' })).toEqual({});
    expect(sanitizeLoadout({ frame: 42, extra: 'x' })).toEqual({});
    expect(sanitizeLoadout(null)).toEqual({});
    expect(sanitizeLoadout(['frame_bamboo'])).toEqual({});
    expect(canEquip('frame_weekpass_gold')).toBe(false);
  });

  it('the wire parser re-checks the loadout on join and on equip', () => {
    const join = parseClientMessage(JSON.stringify({ type: 'seat:join', seatIndex: 0, name: 'A', loadout: { frame: 'frame_weekpass_gold', deck: 'deck_kintsugi' } }));
    expect(join.ok && join.msg.type === 'seat:join' && join.msg.loadout).toEqual({ deck: 'deck_kintsugi' });
    const eq = parseClientMessage(JSON.stringify({ type: 'cosmetics:equip', loadout: { frame: 'frame_indigo_ink' } }));
    expect(eq.ok && eq.msg).toEqual({ type: 'cosmetics:equip', loadout: { frame: 'frame_indigo_ink' } });
    expect(parseClientMessage(JSON.stringify({ type: 'cosmetics:equip' })).ok).toBe(false);
  });
});

function harness() {
  const inbox = new Map<string, ServerMessage[]>();
  const table = new PokerTable({
    roomCode: 'CLUB-COSM',
    economy: createCasualEconomyAdapter(() => {}),
    transport: {
      send(connId, msg) {
        const list = inbox.get(connId) ?? [];
        list.push(JSON.parse(JSON.stringify(msg)) as ServerMessage);
        inbox.set(connId, list);
      },
      close() {},
    },
  });
  const send = (conn: string, msg: ClientMessage) => table.handleRaw(conn, JSON.stringify(msg));
  const state = (conn: string): PublicTableState => {
    const syncs = (inbox.get(conn) ?? []).filter((m) => m.type === 'state:sync');
    const last = syncs[syncs.length - 1];
    if (!last || last.type !== 'state:sync') throw new Error(`no state for ${conn}`);
    return last.state;
  };
  return { table, send, state };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-21T12:00:00Z'));
});
afterEach(() => vi.useRealTimers());

describe('loadout at the table', () => {
  it('everyone sees frame and card back; equip changes it live; locked items never reach the seat', async () => {
    const h = harness();
    await h.table.connect('a', { sb: '10', bb: '20', stack: '2000', timer: '25', seats: '6' });
    await h.table.connect('b', {});
    await h.send('a', { type: 'seat:join', seatIndex: 0, name: 'Anna', loadout: { frame: 'frame_bamboo', deck: 'deck_kintsugi' } });
    await h.send('b', { type: 'seat:join', seatIndex: 1, name: 'Ben', loadout: { frame: 'frame_weekpass_gold' } });

    const seen = h.state('b').seats;
    expect(seen[0]).toMatchObject({ frame: 'frame_bamboo', deck: 'deck_kintsugi' });
    expect(seen[1]!.frame).toBeUndefined();
    expect(seen[1]!.deck).toBeUndefined();

    await h.send('a', { type: 'cosmetics:equip', loadout: { deck: 'deck_indigo_wave' } });
    const after = h.state('b').seats[0]!;
    expect(after.deck).toBe('deck_indigo_wave');
    expect(after.frame).toBeUndefined();
  });

  it('equip needs a seat', async () => {
    const h = harness();
    await h.table.connect('a', { sb: '10', bb: '20', stack: '2000', timer: '25', seats: '6' });
    await h.send('a', { type: 'cosmetics:equip', loadout: { deck: 'deck_indigo_wave' } });
    expect(h.state('a').seats.every((s) => s === null)).toBe(true);
  });
});
