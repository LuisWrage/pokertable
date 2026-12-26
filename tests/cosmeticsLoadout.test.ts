import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { PokerTable } from '../party/pokerTable';
import { parseClientMessage } from '../party/clientMessages';
import { KEEPSAKE_TASK, LEAGUE_GOAL, rimOf } from '../shared/challenges/keepsakes';
import { SEASON_RANKS } from '../shared/competitive/tiers';
import { STOOL_SRC } from '../shared/config/assets';
import { createCasualEconomyAdapter } from '../shared/engine/economyHooks';
import { readFileSync } from 'node:fs';
import {
  SINGLE_SALE_MIN_CENTS, bundleItems, bundlePhase, bundleRestCents, bundlesOf, bundleValueCents, bundles, catalog, products, seasonPhase,
  smallItemsWithoutHome, validateBundles, validateCatalog,
} from '../shared/config/catalog.config';
import {
  BADGE_IDS, BADGE_SRC, CHIP_SKIN_IDS, CHIP_SKIN_SRC, DECK_BACK_SRC, DECK_IDS, FRAME_IDS, RIM_IDS, RIM_SRC, STICKERS, THROW_ART, WIN_IDS, canEquip, tryOnLook,
  canUseSticker, emoteBar, equipBundle, equipState, sanitizeLoadout, stoolSrc, tableLoadout,
} from '../shared/cosmetics/loadout';
import { WIN_MOMENT_MIN_BB, ensoPath, goldSeam, sakuraPetals, shouldPlayWinMoment } from '../src/cosmetics/winMoment';
import type { ClientMessage, PublicTableState, ServerMessage } from '../shared/types/protocol';

describe('equip rules (no purchases yet)', () => {
  it('base items are free, finished purchasable items open in the preview, pass items stay locked', () => {
    expect(equipState('emote_nod')).toBe('free');
    expect(equipState('frame_bamboo')).toBe('preview');
    expect(equipState('deck_kintsugi')).toBe('preview');
    expect(equipState('frame_weekpass_gold')).toBe('earned');
    expect(equipState('badge_season_01')).toBe('earned');
    expect(equipState('bg_kyoto_night')).toBe('preview');
    expect(equipState('win_crane_flight')).toBe('earned');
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

function harness(roomCode = 'CLUB-COSM') {
  const inbox = new Map<string, ServerMessage[]>();
  const table = new PokerTable({
    roomCode,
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

  it('frames are visible at public tables too', async () => {
    const h = harness('CASUAL-C0SMET1C');
    await h.table.connect('a', {});
    await h.send('a', { type: 'seat:join', seatIndex: 0, name: 'Anna', loadout: { frame: 'frame_bamboo' } });
    await h.table.connect('b', {});
    expect(h.state('b').seats.find((s) => s?.name === 'Anna')).toMatchObject({ frame: 'frame_bamboo' });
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

  it('sanitizes the new slots; throws that no longer exist fall back to the tomato, earned badges stay locked; tomato is the default', () => {
    expect(sanitizeLoadout({ throw: 'snowball', badge: 'badge_origami', title: 'title_night_owl', background: 'bg_kyoto_night' }))
      .toEqual({ throw: 'snowball', badge: 'badge_origami', title: 'title_night_owl', background: 'bg_kyoto_night' });
    expect(sanitizeLoadout({ badge: 'badge_season_01' })).toEqual({});
    for (const gone of ['paper_plane', 'sakura', 'shuriken_foam', 'gold_coin', 'sushi']) expect(sanitizeLoadout({ throw: gone }), gone).toEqual({});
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
      loadout: { badge: 'badge_tea_master', title: 'title_quiet_shark', throw: 'poop', background: 'bg_kyoto_night' },
    });
    await h.send('b', { type: 'seat:join', seatIndex: 1, name: 'Ben' });
    const seat = h.state('b').seats[0]!;
    expect(seat).toMatchObject({ badge: 'badge_tea_master', title: 'title_quiet_shark', throw: 'poop' });
    expect((seat as unknown as Record<string, unknown>).background).toBeUndefined();
    await h.send('a', { type: 'emoji:send', emojiId: 'koi_splash' });
    expect(h.inbox('b').some((m) => m.type === 'emoji:broadcast' && m.emojiId === 'koi_splash')).toBe(true);
  });
});

describe('assortment v2 (luis 2026-12-21: "alles genau so wie du es empfohlen hast")', () => {
  const at = (iso: string) => Date.parse(iso);

  it('three throws, all free (luis, 2026-12-26): tomato, poop, snowball', () => {
    const throws = catalog.filter((i) => i.category === 'throw');
    expect(throws.map((i) => i.id)).toEqual(['throw_tomato', 'throw_poop', 'throw_snowball']);
    for (const t of throws) expect(equipState(t.id), t.id).toBe('free');
  });

  it('sets carry the agreed contents and prices, each 20 to 40 % below the single value', () => {
    validateCatalog();
    expect(bundleValueCents('set_teahouse')).toBe(356);
    expect(bundleValueCents('set_night_market')).toBe(436);
    expect(bundleValueCents('set_kitsune')).toBe(357);
    expect(bundleValueCents('set_origami')).toBe(128);
    expect(bundleValueCents('set_sakura')).toBe(198);
    expect(bundles.map((b) => [b.id, b.priceCents])).toEqual([
      ['pack_teahouse', 99], ['set_teahouse', 249], ['set_night_market', 299], ['set_kitsune', 249],
      ['set_origami', 99], ['set_sakura', 129],
    ]);
    for (const b of bundles.filter((x) => x.kind === 'set')) {
      const off = 1 - b.priceCents / bundleValueCents(b.id);
      expect(off, b.id).toBeGreaterThanOrEqual(0.2);
      expect(off, b.id).toBeLessThanOrEqual(0.4);
    }
    expect(bundleItems('set_teahouse')).toEqual([
      'emote_tea_sip', 'badge_tea_master', 'deck_washi_minimal', 'frame_bamboo',
      'emote_tea_bowl', 'emote_bow_deep', 'emote_wagashi', 'emote_gong',
    ]);
  });

  it('nothing is sold alone below 0,99 EUR; sets bring the small pieces', () => {
    expect(SINGLE_SALE_MIN_CENTS).toBe(99);
    expect(products.every((p) => p.priceCents >= 99)).toBe(true);
    expect(products.some((p) => p.itemId === 'frame_bamboo')).toBe(false); // 0,79 EUR: only in the Teehaus set
    expect(smallItemsWithoutHome()).toEqual([]);
    expect(bundleItems('set_origami')).toEqual(['badge_origami', 'title_quiet_shark', 'emote_crane_clap']);
    expect(bundlesOf('deck_sakura').map((b) => b.id)).toEqual(['set_sakura']);
  });

  it('owners of some parts pay the rest of a set, never below 0,99 EUR', () => {
    expect(bundleRestCents('set_kitsune', new Set())).toBe(249);
    expect(bundleRestCents('set_kitsune', new Set(['deck_kitsune', 'frame_vermilion']))).toBe(Math.round((249 * 159) / 357));
    expect(bundleRestCents('set_kitsune', new Set(['deck_kitsune', 'frame_vermilion', 'win_fox_fire', 'emote_fox_smirk']))).toBe(99);
    expect(bundleRestCents('set_kitsune', new Set(bundleItems('set_kitsune')))).toBe(0);
    expect(bundleRestCents('set_teahouse', new Set(['emote_tea_bowl', 'emote_bow_deep']))).toBeLessThan(249);
  });

  it('rejects bundles that are not cheaper, too cheap or hold unknown or unsellable items', () => {
    const base = { id: 'x', kind: 'set' as const, nameDe: 'X', priceCents: 249, entries: ['deck_kitsune', 'frame_vermilion'] };
    expect(() => validateBundles(catalog, [base])).toThrow(/not cheaper/);
    expect(() => validateBundles(catalog, [{ ...base, priceCents: 49 }])).toThrow(/minimum/);
    expect(() => validateBundles(catalog, [{ ...base, priceCents: 99, entries: ['nope', 'deck_kitsune'] }])).toThrow(/entry/);
    expect(() => validateBundles(catalog, [{ ...base, priceCents: 99, entries: ['frame_snow', 'deck_kitsune'] }])).toThrow(/entry/);
    // A season piece only in a set of its own season; a set's season must exist.
    expect(() => validateBundles(catalog, [{ ...base, priceCents: 149, entries: ['deck_yuki', 'deck_kitsune'] }])).toThrow(/Season entry/);
    expect(() => validateBundles(catalog, [{ ...base, priceCents: 149, entries: ['deck_sakura', 'deck_kitsune'], season: 'winter_2027' as const }])).toThrow(/Season entry/);
    expect(() => validateBundles(catalog, [{ ...base, priceCents: 99, season: 'nope' as never }])).toThrow(/season/);
  });

  it('season pieces: Yuki and the snow garden only while winter runs, the earned ones stay locked', () => {
    expect(seasonPhase('winter_2027', at('2026-12-21T12:00:00Z'))).toBe('upcoming');
    expect(seasonPhase('winter_2027', at('2027-02-01T00:00:00Z'))).toBe('active');
    expect(seasonPhase('winter_2027', at('2027-04-01T00:00:00Z'))).toBe('ended');
    expect(equipState('deck_yuki')).toBe('season');
    expect(equipState('deck_yuki', at('2027-02-01T00:00:00Z'))).toBe('preview');
    expect(equipState('deck_yuki', at('2027-05-01T00:00:00Z'))).toBe('season');
    expect(equipState('frame_snow', at('2027-02-01T00:00:00Z'))).toBe('earned');
    expect(equipState('chips_snow')).toBe('earned');
    expect(sanitizeLoadout({ deck: 'deck_yuki' })).toEqual({});
  });

  it('try-on shows locked pieces too and names the ones whose art is missing, without wearing anything', () => {
    const base = { deck: 'deck_kitsune' as const };
    const t = tryOnLook(base, bundleItems('set_sakura'));
    expect(t.look.deck).toBe('deck_sakura'); // locked until April, still shown
    expect(t.look.win).toBe('win_sakura_wind');
    expect(t.missing).toEqual([]);
    const k = tryOnLook(base, bundleItems('set_kitsune'));
    expect(k.missing).toEqual(['win_fox_fire']);
    expect(k.look.emotes?.slice(0, 2)).toEqual(['fox_smirk', 'fan_hide']);
    expect(tryOnLook(base, ['frame_weekpass_gold']).look.frame).toBe('frame_weekpass_gold');
    expect(base).toEqual({ deck: 'deck_kitsune' });
  });

  it('the Sakura set and its card back wait for season 2, the Origami set is sold all year', () => {
    expect(bundlePhase('set_origami')).toBe('none');
    expect(bundlePhase('set_sakura', at('2026-12-21T12:00:00Z'))).toBe('upcoming');
    expect(bundlePhase('set_sakura', at('2027-05-01T00:00:00Z'))).toBe('active');
    expect(bundlePhase('set_sakura', at('2027-07-01T00:00:00Z'))).toBe('ended');
    expect(equipState('deck_sakura', at('2026-12-21T12:00:00Z'))).toBe('season');
    expect(equipState('deck_sakura', at('2027-05-01T00:00:00Z'))).toBe('preview');
    expect(existsSync(resolve('public', `.${DECK_BACK_SRC.deck_sakura}`))).toBe(true);
  });

  it('chip sets and win moments are wearable slots, checked like every other slot', () => {
    expect(sanitizeLoadout({ chips: 'chips_pearl', win: 'win_ink_stroke' })).toEqual({ chips: 'chips_pearl', win: 'win_ink_stroke' });
    expect(sanitizeLoadout({ chips: 'chips_snow', win: 'win_crane_flight' })).toEqual({});
    expect(sanitizeLoadout({ chips: 'win_ink_stroke', win: 'chips_pearl' })).toEqual({});
    expect(tableLoadout({ chips: 'chips_copper_ivory', win: 'win_sakura_wind' })).toEqual({ chips: 'chips_copper_ivory', win: 'win_sakura_wind' });
    expect(equipState('win_lantern_glow')).toBe('soon'); // waits for its art
    for (const id of [...CHIP_SKIN_IDS, ...WIN_IDS, ...DECK_IDS, ...FRAME_IDS]) expect(catalog.some((i) => i.id === id), id).toBe(true);
    for (const src of Object.values(CHIP_SKIN_SRC)) expect(existsSync(resolve('public', `.${src}`)), src).toBe(true);
  });

  it('"Anlegen" wears what a set can give today and keeps the tray at eight', () => {
    const k = equipBundle({ emotes: ['koi_splash'] }, bundleItems('set_kitsune'));
    expect(k.loadout).toMatchObject({ deck: 'deck_kitsune', frame: 'frame_vermilion' });
    expect(k.loadout.emotes!.slice(0, 3)).toEqual(['fox_smirk', 'fan_hide', 'koi_splash']);
    expect(k.loadout.emotes).toHaveLength(8);
    expect([k.worn, k.waiting]).toEqual([4, 1]); // Fuchsfeuer waits for its art
    const t = equipBundle({}, bundleItems('set_teahouse'));
    expect(t.loadout).toMatchObject({ deck: 'deck_washi_minimal', frame: 'frame_bamboo', badge: 'badge_tea_master' });
    expect([t.worn, t.waiting]).toEqual([4, 4]);
    const n = equipBundle({}, bundleItems('set_night_market'));
    expect(n.loadout).toMatchObject({ background: 'bg_kyoto_night', frame: 'frame_indigo_ink', title: 'title_night_owl' });
  });

  it('a win moment plays only after a showdown or for a pot of at least 20 big blinds', () => {
    expect(WIN_MOMENT_MIN_BB).toBe(20);
    expect(shouldPlayWinMoment({ showdown: true, amount: 30 }, 20)).toBe(true);
    expect(shouldPlayWinMoment({ amount: 399 }, 20)).toBe(false);
    expect(shouldPlayWinMoment({ amount: 400 }, 20)).toBe(true);
    expect(shouldPlayWinMoment({ amount: 400 }, 0)).toBe(false);
  });

  it('petals are the same on every client and land on the stool rim', () => {
    const a = Array.from({ length: 16 * 8 }, (_, k) => {
      const ang = ((k % 16) / 16) * Math.PI * 2;
      return sakuraPetals(Math.cos(ang), Math.sin(ang), 1000 + k, k % 3 === 0);
    }).flat();
    expect(sakuraPetals(0, -1, 42, false)).toEqual(sakuraPetals(0, -1, 42, false));
    expect(sakuraPetals(0, -1, 42, false)).toHaveLength(12);
    expect(sakuraPetals(1, 0, 42, true)).toHaveLength(5);
    for (const p of a) {
      const r = Math.hypot(p.ex, p.ey);
      expect(r).toBeGreaterThanOrEqual(0.47);
      expect(r).toBeLessThanOrEqual(0.55);
      // Never across the cushion with name and stack: both legs of the path keep to the rim or outside it.
      const dist = (ax: number, ay: number, bx: number, by: number) => {
        const vx = bx - ax, vy = by - ay;
        const t = Math.max(0, Math.min(1, -(ax * vx + ay * vy) / (vx * vx + vy * vy)));
        return Math.hypot(ax + t * vx, ay + t * vy);
      };
      expect(dist(p.sx, p.sy, p.mx, p.my)).toBeGreaterThanOrEqual(0.43);
      expect(dist(p.mx, p.my, p.ex, p.ey)).toBeGreaterThanOrEqual(0.43);
      expect(p.delay).toBeLessThan(0.5);
    }
  });

  it('the Atelier rest picture of the ink circle is the same ensō the table draws', () => {
    expect(readFileSync(resolve('public/assets/fx/win-ink-enso.svg'), 'utf8')).toContain(ensoPath());
    expect(existsSync(resolve('public/assets/fx/win-sakura-rest.svg'))).toBe(true);
  });

  it('Goldnaht: the rest picture is the seam the table draws, it stays on the hinoki rim and is earned, not sold', () => {
    const g = goldSeam();
    const svg = readFileSync(resolve('public/assets/fx/win-gold-seam.svg'), 'utf8');
    for (const d of [g.main, ...g.branches]) expect(svg).toContain(d);
    expect(goldSeam()).toEqual(g); // same seam on every client
    for (const d of [g.main, ...g.branches]) {
      for (const [, x, y] of d.matchAll(/([\d.]+) ([\d.]+)/g)) {
        const r = Math.hypot(Number(x) - 50, Number(y) - 50);
        expect(r, d).toBeGreaterThanOrEqual(42);
        expect(r, d).toBeLessThanOrEqual(49.7);
      }
    }
    expect(WIN_IDS).toContain('win_gold_seam');
    expect(equipState('win_gold_seam')).toBe('earned');
    expect(sanitizeLoadout({ win: 'win_gold_seam' })).toEqual({});
    expect(sanitizeLoadout({ win: 'win_gold_seam' }, ['win_gold_seam'])).toEqual({ win: 'win_gold_seam' });
    expect(equipState('win_crane_flight', undefined, ['win_crane_flight'])).toBe('earned'); // still without a picture
    // A set without a win moment leaves the earned one on.
    expect(equipBundle({ win: 'win_gold_seam' }, ['frame_bamboo']).loadout).toEqual({ win: 'win_gold_seam', frame: 'frame_bamboo' });
    expect(tryOnLook({}, ['win_gold_seam']).look.win).toBe('win_gold_seam');
  });

  it('every badge has its picture, and the two of the rarest hands are only for those who won them', () => {
    for (const id of BADGE_IDS) expect(existsSync(resolve('public', `.${BADGE_SRC[id]}`)), id).toBe(true);
    for (const id of ['badge_straight_flush', 'badge_royal_flush'] as const) {
      expect(KEEPSAKE_TASK[id], id).toBeTruthy();
      expect(sanitizeLoadout({ badge: id })).toEqual({});
      expect(sanitizeLoadout({ badge: id }, [id])).toEqual({ badge: id });
    }
  });

  it('the table shows chip set and win moment of a seat to everyone', async () => {
    const h = harness();
    await h.table.connect('a', { sb: '10', bb: '20', stack: '2000', timer: '25', seats: '6' });
    await h.table.connect('b', {});
    await h.send('a', { type: 'seat:join', seatIndex: 0, name: 'Anna', loadout: { chips: 'chips_pearl', win: 'win_sakura_wind' } });
    await h.send('b', { type: 'seat:join', seatIndex: 1, name: 'Ben', loadout: { chips: 'chips_snow' } });
    expect(h.state('b').seats[0]).toMatchObject({ chips: 'chips_pearl', win: 'win_sakura_wind' });
    expect(h.state('a').seats[1]!.chips).toBeUndefined();
    await h.send('a', { type: 'cosmetics:equip', loadout: { win: 'win_ink_stroke' } });
    const after = h.state('b').seats[0]!;
    expect(after.win).toBe('win_ink_stroke');
    expect(after.chips).toBeUndefined();
  });
});

describe('league rims', () => {
  it('has one finished picture, one task and one goal for every league', () => {
    expect(RIM_IDS).toEqual(SEASON_RANKS.map((r) => rimOf(r.id)));
    for (const id of RIM_IDS) {
      expect(existsSync(new URL(`../public${RIM_SRC[id]}`, import.meta.url)), id).toBe(true);
      expect(KEEPSAKE_TASK[id], id).toBeTruthy();
      expect(LEAGUE_GOAL[id], id).toBeTruthy();
      expect(equipState(id)).toBe('earned');
      expect(sanitizeLoadout({ rim: id })).toEqual({});
      expect(sanitizeLoadout({ rim: id, frame: 'frame_bamboo' }, [id])).toEqual({ rim: id, frame: 'frame_bamboo' });
      expect(stoolSrc(id)).toBe(RIM_SRC[id]);
    }
    expect(stoolSrc(undefined)).toBe(STOOL_SRC);
  });
});
