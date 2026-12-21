import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { PokerTable } from '../party/pokerTable';
import { parseClientMessage } from '../party/clientMessages';
import { createCasualEconomyAdapter } from '../src/engine/economyHooks';
import { catalog } from '../src/config/catalog.config';
import { BADGE_SRC, DECK_BACK_SRC, DECK_IDS, FRAME_IDS, STICKERS, THROW_ART, canEquip, canUseSticker, emoteBar, equipState, sanitizeLoadout, tableLoadout } from '../src/cosmetics/loadout';
import type { ClientMessage, PublicTableState, ServerMessage } from '../src/types/protocol';

describe('equip rules (no purchases yet)', () => {
  it('base items are free, finished purchasable items open in the preview, pass items stay locked', () => {
    expect(equipState('emote_nod')).toBe('free');
    expect(equipState('frame_bamboo')).toBe('preview');
    expect(equipState('deck_kintsugi')).toBe('preview');
    expect(equipState('frame_weekpass_gold')).toBe('earned');
    expect(equipState('badge_season_01')).toBe('earned');
    expect(equipState('bg_kyoto_night')).toBe('preview');
    expect(equipState('throw_gold_coin')).toBe('earned');
    expect(equipState('emote_tea_sip')).toBe('preview');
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
  const inbox_ = (conn: string) => inbox.get(conn) ?? [];
  return { table, send, state, inbox: inbox_ };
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

describe('stickers, throws, badges, titles, floor (luis asset pack, 2026-12-21)', () => {
  it('every sticker, throw and badge asset exists on disk', () => {
    for (const s of STICKERS) expect(existsSync(resolve('public', `.${s.src}`)), s.src).toBe(true);
    for (const a of Object.values(THROW_ART)) {
      expect(existsSync(resolve('public', `.${a.flight}`)), a.flight).toBe(true);
      expect(existsSync(resolve('public', `.${a.impact}`)), a.impact).toBe(true);
    }
    for (const src of Object.values(BADGE_SRC)) expect(existsSync(resolve('public', `.${src}`)), src).toBe(true);
  });

  it('the tray always holds eight stickers, chosen first, no duplicates, locked ones dropped', () => {
    expect(emoteBar(undefined).map((s) => s.id)).toEqual(['sweat', 'thinking', 'laugh', 'cool', 'fire', 'clap', 'salt', 'skull']);
    const bar = emoteBar(['koi_splash', 'gg', 'koi_splash', 'nope']).map((s) => s.id);
    expect(bar).toHaveLength(8);
    expect(bar.slice(0, 2)).toEqual(['koi_splash', 'gg']);
    expect(new Set(bar).size).toBe(8);
  });

  it('sanitizes the new slots; pass throws and earned badges stay locked; tomato is the default', () => {
    expect(sanitizeLoadout({ throw: 'sakura', badge: 'badge_origami', title: 'title_night_owl', background: 'bg_kyoto_night' }))
      .toEqual({ throw: 'sakura', badge: 'badge_origami', title: 'title_night_owl', background: 'bg_kyoto_night' });
    expect(sanitizeLoadout({ throw: 'gold_coin', badge: 'badge_season_01' })).toEqual({});
    expect(sanitizeLoadout({ throw: 'tomato' })).toEqual({});
    expect(sanitizeLoadout({ emotes: ['nod', 'x', 'nod', 42] })).toEqual({ emotes: ['nod'] });
    expect(tableLoadout({ background: 'bg_kyoto_night', deck: 'deck_kintsugi' })).toEqual({ deck: 'deck_kintsugi' });
    expect(canUseSticker('tea_sip')).toBe(true);
    expect(canUseSticker('laugh')).toBe(true);
    expect(canUseSticker('nope')).toBe(false);
  });

  it('the table shows badge, title and throw motif; catalog stickers can be sent', async () => {
    const h = harness();
    await h.table.connect('a', { sb: '10', bb: '20', stack: '2000', timer: '25', seats: '6' });
    await h.table.connect('b', {});
    await h.send('a', {
      type: 'seat:join', seatIndex: 0, name: 'Anna',
      loadout: { badge: 'badge_tea_master', title: 'title_quiet_shark', throw: 'sakura', background: 'bg_kyoto_night' },
    });
    await h.send('b', { type: 'seat:join', seatIndex: 1, name: 'Ben' });
    const seat = h.state('b').seats[0]!;
    expect(seat).toMatchObject({ badge: 'badge_tea_master', title: 'title_quiet_shark', throw: 'sakura' });
    expect((seat as unknown as Record<string, unknown>).background).toBeUndefined();
    await h.send('a', { type: 'emoji:send', emojiId: 'koi_splash' });
    expect(h.inbox('b').some((m) => m.type === 'emoji:broadcast' && m.emojiId === 'koi_splash')).toBe(true);
  });
});
