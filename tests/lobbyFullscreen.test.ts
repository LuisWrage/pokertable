import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  createDefaultProfile,
  createLocalProfileRepository,
  type CompetitiveProfile,
} from '../src/competitive/profileStore';
import { COMPETITIVE_TIERS, getRank, getTier } from '../shared/competitive/tiers';
import CompetitiveLobby, { tierLockReason } from '../src/components/competitive/CompetitiveLobby';
import SeasonLeaderboard from '../src/components/competitive/SeasonLeaderboard';
import { buyInStops, snapBuyIn } from '../src/components/lobby/BuyInScale';
import { KEEPSAKES, LEAGUE_GOAL } from '../shared/challenges/keepsakes';
import CosmeticShopView from '../src/components/lobby/CosmeticShopView';
import Lobby from '../src/components/lobby/Lobby';
import AccountSheet from '../src/components/lobby/AccountSheet';
import LobbyStageCanvas from '../src/components/lobby/LobbyStageCanvas';
import LobbyTopBar from '../src/components/lobby/LobbyTopBar';
import {
  commitPlayerName,
  isTableView,
  LOBBY_VIEW_KEY,
  LOBBY_VIEWS,
  MAX_PLAYER_NAME,
  readLobbyView,
  readPlayerName,
  writeLobbyView,
  type LobbyView,
} from '../src/components/lobby/lobbyState';
import {
  chipSignature,
  competitiveChipColumns,
  DEFAULT_CASUAL_PREVIEW,
  DEFAULT_COMPETITIVE_PREVIEW,
  stageSceneFor,
  stoolSlots,
} from '../src/components/lobby/stageScene';
import { NAME_KEY } from '../src/room/roomSession';
import { memoryStorage } from './support/memoryStorage';
import { catalog } from '../shared/config/catalog.config';
import { DECK_BACK_SRC, isComplete } from '../shared/cosmetics/loadout';

const count = (html: string, needle: string) => html.split(needle).length - 1;
const chipTotal = (cols: ReturnType<typeof competitiveChipColumns>) => cols.reduce((n, c) => n + c.count, 0);

const topBar = (view: LobbyView, extra: Record<string, unknown> = {}) =>
  renderToStaticMarkup(
    createElement(LobbyTopBar, {
      view,
      onNavigate: () => undefined,
      bankroll: 5_000,
      rank: getRank('bronze'),
      rp: 0,
      name: 'Luis',
      nav: LOBBY_VIEWS,
      ...extra,
    }),
  );

/** What stands inside the profile chip. */
const profileChip = (html: string) => /<button[^>]*data-qa="account"[^>]*>(.*?)<\/button>/.exec(html)?.[1] ?? '';

describe('flat navigation', () => {
  it('has exactly Casual, Competitive, Challenges, Rangliste, Atelier in this order', () => {
    expect(LOBBY_VIEWS.map((v) => v.label)).toEqual(['Casual', 'Competitive', 'Challenges', 'Rangliste', 'Atelier']);
    expect(LOBBY_VIEWS.map((v) => v.id)).toEqual(['casual', 'competitive', 'challenges', 'rangliste', 'shop']);
  });

  it('marks exactly the active destination and renders no second tab level', () => {
    for (const v of LOBBY_VIEWS) {
      const html = topBar(v.id);
      expect(count(html, 'aria-current="page"')).toBe(1);
      expect(html).toMatch(new RegExp(`aria-current="page"[^>]*><span class="lc-nav-word">${v.label}<`));
      expect(count(html, 'class="lc-nav-item')).toBe(LOBBY_VIEWS.length);
      expect(html).not.toContain('role="tablist"');
    }
  });

  it('draws the destinations it is given, and no rail for none', () => {
    const two = topBar('casual', { nav: LOBBY_VIEWS.slice(0, 2) });
    expect(count(two, 'class="lc-nav-item')).toBe(2);
    expect(topBar('shop', { nav: [] })).not.toContain('lc-nav');
  });

  it('remembers the chosen view and still reads the old casual / competitive values', () => {
    const storage = memoryStorage();
    expect(readLobbyView(storage)).toBe('casual');
    for (const v of LOBBY_VIEWS) {
      writeLobbyView(storage, v.id);
      expect(storage.data.get(LOBBY_VIEW_KEY)).toBe(v.id);
      expect(readLobbyView(storage)).toBe(v.id);
    }
    expect(readLobbyView(memoryStorage({ [LOBBY_VIEW_KEY]: 'competitive' }))).toBe('competitive');
    expect(readLobbyView(memoryStorage({ [LOBBY_VIEW_KEY]: 'tables' }))).toBe('casual');
    expect(readLobbyView(memoryStorage())).toBe('casual');
  });

  it('a pending session summary always opens Competitive', () => {
    expect(readLobbyView(memoryStorage({ [LOBBY_VIEW_KEY]: 'shop' }), true)).toBe('competitive');
  });

  it('Casual and Competitive light the table, Rangliste and Shop step it back', () => {
    expect(LOBBY_VIEWS.filter((v) => isTableView(v.id)).map((v) => v.id)).toEqual(['casual', 'competitive']);
    expect(stageSceneFor('casual', DEFAULT_COMPETITIVE_PREVIEW, DEFAULT_CASUAL_PREVIEW).focus).toBe('table');
    expect(stageSceneFor('competitive', DEFAULT_COMPETITIVE_PREVIEW, DEFAULT_CASUAL_PREVIEW).focus).toBe('table');
    expect(stageSceneFor('rangliste', DEFAULT_COMPETITIVE_PREVIEW, DEFAULT_CASUAL_PREVIEW).focus).toBe('dimmed');
    expect(stageSceneFor('shop', DEFAULT_COMPETITIVE_PREVIEW, DEFAULT_CASUAL_PREVIEW).focus).toBe('dimmed');
  });

  it('the whole lobby renders as one fullscreen room: stage, top line, console, no split screen', () => {
    const html = renderToStaticMarkup(createElement(Lobby, { navigate: () => undefined }));
    expect(html).toContain('data-qa="lobby"');
    expect(html).toContain('data-view="casual"');
    expect(html).toContain('data-qa="lobby-stage"');
    expect(html).toContain('data-qa="lobby-top"');
    expect(html).toContain('data-qa="competitive-lobby"');
    expect(html).toContain('data-qa="casual-lobby"');
    for (const old of ['kyoto-lobby-panel', 'kyoto-lobby-stage', 'kc-mode-switch', 'kc-subnav', 'kc-name-input', 'kyoto-lobby-title']) {
      expect(html).not.toContain(old);
    }
    expect(html).not.toContain('type="range"');
  });
});

describe('the player: one chip in the top line, the name changed in Konto', () => {
  it('is one button with the league, the name and the Ranking Points, and no field', () => {
    const html = topBar('competitive', { rp: 70, accountLabel: 'Konto' });
    expect(count(html, 'data-qa="account"')).toBe(1);
    expect(html).toContain('aria-label="Konto: Luis, 70 RP, Liga Bronze"');
    const chip = profileChip(html);
    expect(chip).toContain('alt="Bronze"');
    expect(chip).toContain('data-qa="name">Luis<');
    expect(chip).toContain('data-qa="rp">70</span><span class="lc-qty-unit">RP<');
    expect(chip).not.toContain('Konto');
    expect(html).not.toContain('<input');
  });

  it('shows a guest a person, the name if there is one, and the way to an account', () => {
    const said = (name: string) => profileChip(topBar('casual', { rp: null, name, accountLabel: 'Anmelden' })).replace(/<[^>]*>/g, '');
    expect(said('Luis')).toBe('Luis·Anmelden');
    expect(said('')).toBe('Anmelden');
  });

  it('asks for a name on the chip while there is none', () => {
    expect(profileChip(topBar('casual', { name: '' }))).toContain('data-qa="name">Name wählen<');
  });

  it('marks the chip as the open page on Konto', () => {
    expect(topBar('konto', { nav: [], accountLabel: 'Konto' })).toMatch(/<button[^>]*aria-current="page"[^>]*data-qa="account"/);
  });

  it('has one field for the name in Konto, with the length cap', () => {
    const html = renderToStaticMarkup(createElement(AccountSheet, { name: 'Luis', onCommitName: () => undefined, asksName: false }));
    expect(html).toContain('<h2 class="lc-sheet-title">Konto</h2>');
    expect(html).toContain('Dein Name');
    expect(count(html, '<input')).toBe(1);
    expect(html).toContain('data-qa="name-edit"');
    expect(html).toContain('value="Luis"');
    expect(html).toContain(`maxLength="${MAX_PLAYER_NAME}"`);
  });

  it('saves one edit for Casual (join name) and Competitive (profile) at once', () => {
    const storage = memoryStorage();
    const repo = createLocalProfileRepository(storage, () => 1_000);
    const update = (fn: (p: CompetitiveProfile) => CompetitiveProfile) => {
      const next = fn(repo.load());
      repo.save(next);
      return next;
    };
    const saved = commitPlayerName('  Luis   W.  ', '', storage, update);
    expect(saved).toBe('Luis W.');
    expect(storage.data.get(NAME_KEY)).toBe('Luis W.');
    expect(repo.load().displayName).toBe('Luis W.');
    expect(readPlayerName(storage, repo.load())).toBe('Luis W.');
  });

  it('treats an empty edit as a cancel and caps the length', () => {
    const storage = memoryStorage({ [NAME_KEY]: 'Luis' });
    let touched = 0;
    expect(commitPlayerName('   ', 'Luis', storage, () => void touched++)).toBe('Luis');
    expect(touched).toBe(0);
    expect(storage.data.get(NAME_KEY)).toBe('Luis');
    const long = commitPlayerName('x'.repeat(40), 'Luis', storage, () => undefined);
    expect(long).toHaveLength(MAX_PLAYER_NAME);
  });

  it('falls back to the competitive profile name when no casual name is stored', () => {
    expect(readPlayerName(memoryStorage(), { displayName: 'Mara' })).toBe('Mara');
    expect(readPlayerName(memoryStorage(), { displayName: '' })).toBe('');
  });
});

describe('the table reacts to tier and buy-in', () => {
  it('every tier writes its own blinds on the felt', () => {
    const blinds = COMPETITIVE_TIERS.map((t) => stageSceneFor('competitive', { tierId: t.id, buyIn: t.minBuyIn, locked: false }, DEFAULT_CASUAL_PREVIEW).blinds);
    expect(blinds).toEqual(['10 / 20', '25 / 50', '100 / 200', '250 / 500']);
  });

  it('every tier lays different chips and its own light tint on the table', () => {
    const scenes = COMPETITIVE_TIERS.map((t) => stageSceneFor('competitive', { tierId: t.id, buyIn: t.minBuyIn, locked: false }, DEFAULT_CASUAL_PREVIEW));
    expect(new Set(scenes.map((s) => chipSignature(s.chips))).size).toBe(4);
    expect(scenes.map((s) => s.tint)).toEqual(COMPETITIVE_TIERS.map((t) => t.accentColor));
    // Fuller and more valuable from Basalt up to Shogun.
    const totals = scenes.map((s) => chipTotal(s.chips));
    expect(totals).toEqual([...totals].sort((a, b) => a - b));
    expect(new Set(totals).size).toBe(4);
    expect(scenes[3].chips.length).toBeGreaterThan(scenes[0].chips.length);
  });

  it('the pile grows chip by chip with the buy-in and never shrinks on the way up', () => {
    for (const tier of COMPETITIVE_TIERS) {
      let last = 0;
      let changes = 0;
      for (let b = tier.minBuyIn; b <= tier.maxBuyIn; b += tier.bigBlind) {
        const total = chipTotal(competitiveChipColumns(tier.id, b));
        expect(total).toBeGreaterThanOrEqual(last);
        if (total !== last) changes++;
        last = total;
      }
      expect(changes).toBeGreaterThanOrEqual(8);
      expect(chipTotal(competitiveChipColumns(tier.id, tier.maxBuyIn))).toBeGreaterThan(chipTotal(competitiveChipColumns(tier.id, tier.minBuyIn)));
    }
  });

  it('a locked tier can be previewed with face-down cards', () => {
    const open = stageSceneFor('competitive', { tierId: 'basalt', buyIn: 1_500, locked: false }, DEFAULT_CASUAL_PREVIEW);
    const locked = stageSceneFor('competitive', { tierId: 'shogun', buyIn: 37_500, locked: true }, DEFAULT_CASUAL_PREVIEW);
    expect(open.cards).toBe('open');
    expect(locked.cards).toBe('hidden');
    expect(locked.blinds).toBe('250 / 500');
  });

  it('Casual shows open cards and follows blinds and seats', () => {
    const a = stageSceneFor('casual', DEFAULT_COMPETITIVE_PREVIEW, { ...DEFAULT_CASUAL_PREVIEW, smallBlind: 5, bigBlind: 10, stackBB: 100, seats: 6 });
    const b = stageSceneFor('casual', DEFAULT_COMPETITIVE_PREVIEW, { ...DEFAULT_CASUAL_PREVIEW, smallBlind: 50, bigBlind: 100, stackBB: 300, seats: 9 });
    expect(a.mode).toBe('casual');
    expect(a.cards).toBe('open');
    expect(a.tint).toBeNull();
    expect(a.blinds).toBe('5 / 10');
    expect(b.blinds).toBe('50 / 100');
    expect(b.seats).toBe(9);
    expect(chipSignature(a.chips)).not.toBe(chipSignature(b.chips));
  });

  it('the stage component renders exactly the scene it is given', () => {
    const render = (tierId: 'basalt' | 'shogun', buyIn: number, locked = false) => {
      const scene = stageSceneFor('competitive', { tierId, buyIn, locked }, DEFAULT_CASUAL_PREVIEW);
      return { scene, html: renderToStaticMarkup(createElement(LobbyStageCanvas, { scene, dockHeight: 200, topHeight: 60, parallax: false })) };
    };
    const low = render('basalt', 1_000);
    const high = render('basalt', 2_000);
    const shogun = render('shogun', 37_500, true);
    expect(low.html).toContain('data-stage-blinds="10 / 20"');
    expect(shogun.html).toContain('data-stage-blinds="250 / 500"');
    expect(shogun.html).toContain('data-stage-cards="hidden"');
    expect(shogun.html).toContain('is-locked');
    // Real ChipStack sprites, one clay disc per chip.
    expect(count(low.html, 'class="kyoto-chip-disc"')).toBe(chipTotal(low.scene.chips));
    expect(count(high.html, 'class="kyoto-chip-disc"')).toBe(chipTotal(high.scene.chips));
    expect(count(high.html, 'class="kyoto-chip-disc"')).toBeGreaterThan(count(low.html, 'class="kyoto-chip-disc"'));
    expect(low.html).toContain('data-chips="playerStack"');
    expect(low.html).toContain('/assets/chips/clay-100.webp');
    expect(low.html).toContain('/assets/cards/4color/AS.svg');
    expect(low.html).toContain('/assets/cards/classic/KD.svg');
  });

  it('stools start at the player place bottom centre and stay around the oval', () => {
    for (const n of [2, 4, 6, 8, 9]) {
      const slots = stoolSlots(n);
      expect(slots).toHaveLength(n);
      expect(slots[0].x).toBeCloseTo(50, 1);
      expect(slots[0].y).toBeGreaterThan(100);
      for (const s of slots) {
        expect(s.x).toBeGreaterThan(-6);
        expect(s.x).toBeLessThan(106);
        expect(s.y).toBeGreaterThan(-12);
        expect(s.y).toBeLessThan(112);
      }
    }
  });
});

describe('buy-in scale', () => {
  it('snaps to whole big blinds inside the range', () => {
    expect(snapBuyIn(1_000, 2_000, 20, 0)).toBe(1_000);
    expect(snapBuyIn(1_000, 2_000, 20, 1)).toBe(2_000);
    expect(snapBuyIn(1_000, 2_000, 20, 0.5)).toBe(1_500);
    expect(snapBuyIn(1_000, 2_000, 20, 0.333)).toBe(1_340);
    expect(snapBuyIn(1_000, 2_000, 20, -3)).toBe(1_000);
    expect(snapBuyIn(1_000, 2_000, 20, 7)).toBe(2_000);
    expect(snapBuyIn(1_800, 1_800, 20, 0.4)).toBe(1_800);
    // Ratholing floor that is not on the step grid: the top stop is still reachable.
    expect(snapBuyIn(1_810, 2_000, 20, 1)).toBe(2_000);
  });

  it('offers Min, Mitte and Max as stop points', () => {
    const tier = getTier('basalt');
    expect(buyInStops(tier.minBuyIn, tier.maxBuyIn, tier.bigBlind).map((s) => [s.label, s.value])).toEqual([
      ['Min', 1_000],
      ['Mitte', 1_500],
      ['Max', 2_000],
    ]);
  });

  it('names why a tier is locked', () => {
    const shogun = getTier('shogun');
    const basalt = getTier('basalt');
    expect(tierLockReason(shogun, 0, 5_000, shogun.minBuyIn)).toBe('rp');
    expect(tierLockReason(basalt, 0, 400, basalt.minBuyIn)).toBe('bankroll');
    expect(tierLockReason(basalt, 0, 5_000, basalt.minBuyIn)).toBeNull();
  });
});

describe('Atelier (equip phase, luis 2026-12-21)', () => {
  it('offers an earned piece to its owner on every shelf and keeps it locked for everybody else', () => {
    const status = (owned: string[], id: string) =>
      new RegExp(`data-qa="equip-\\w+-${id}".*?lc-fach-status[^>]*>([^<]*)`).exec(renderToStaticMarkup(createElement(CosmeticShopView, { owned })))?.[1];
    for (const id of KEEPSAKES) {
      expect(status([], id), id).toBe(LEAGUE_GOAL[id] ?? 'Meilenstein');
      expect(status([id], id), id).toBe('Tragen');
    }
  });

  it('shows every catalog item that has a picture, and none that has not (decks, frames, chips, wins, stickers, throws, badges, titles, floor)', () => {
    const html = renderToStaticMarkup(createElement(CosmeticShopView));
    expect(count(html, 'data-qa="equip-deck-')).toBe(8);
    expect(count(html, 'data-qa="equip-frame-')).toBe(7);
    expect(count(html, 'data-qa="equip-rim-')).toBe(7);
    expect(count(html, 'data-qa="equip-chips-')).toBe(5);
    expect(count(html, 'data-qa="equip-win-')).toBe(4);
    expect(count(html, 'data-qa="equip-throw-')).toBe(3);
    expect(count(html, 'data-qa="equip-badge-')).toBe(10);
    expect(count(html, 'data-qa="equip-title-')).toBe(3);
    expect(count(html, 'data-qa="equip-background-')).toBe(2);
    expect(count(html, 'data-qa="emote-slot-')).toBe(8);
    expect(count(html, 'data-qa="emote-')).toBeGreaterThanOrEqual(18 + 8);
    // The two original stickers keep their tray names (Schwitzen, Nachdenken).
    for (const i of catalog.filter((c) => c.id !== 'emote_sweat' && c.id !== 'emote_think')) {
      expect(html.includes(i.nameDe.replace('&', '&amp;')), i.id).toBe(isComplete([i.id]));
    }
    expect(html).not.toContain('<s>');
    expect(html).toContain('role="radiogroup"');
    // Exhibits are pictures; the only drawn sign is the check beside "Getragen".
    expect(html.replace(/<span class="lc-fach-status is-worn"><svg/g, '<span')).not.toContain('<svg');
  });

  it('stages decks only from real card backs that exist in public/assets', () => {
    const html = renderToStaticMarkup(createElement(CosmeticShopView));
    for (const src of Object.values(DECK_BACK_SRC)) {
      expect(html).toContain(src);
      expect(existsSync(resolve('public', `.${src}`)), src).toBe(true);
    }
    expect(html).toContain('/assets/raster/stool-topdown.webp');
  });

  it('nothing is for sale: no buy button, pass items stay locked', () => {
    const html = renderToStaticMarkup(createElement(CosmeticShopView));
    expect(html).not.toMatch(/Kaufen<|Jetzt kaufen/);
    expect(html).toMatch(/data-qa="equip-frame-frame_weekpass_gold"[^>]*>/);
    // Ranked hands earn no season pieces yet, so nothing promises it.
    expect(html).not.toContain('Ranglisten-Händen');
    // Locked pieces can still be tapped to look at them in the try-on; they show the lock, never "Tragen".
    expect(html).toMatch(/class="lc-fach is-locked"[^>]*data-qa="equip-frame-frame_weekpass_gold"/);
    expect(html).toMatch(/data-qa="equip-frame-frame_weekpass_gold"[^>]*>(?:(?!<\/button>).)*Wochenpass/s);
  });
});

/* ------------------------------------------------------------------------------------------ */
/* Game screen (luis, 2026-12-16): what stands in the page. How it looks: scripts/qa/look.mjs  */
/* ------------------------------------------------------------------------------------------ */

/** Text of every mono span in a piece of markup. */
const monoTexts = (html: string) => [...html.matchAll(/<span class="lc-num[^"]*"[^>]*>([^<]*)<\/span>/g)].map((m) => m[1] ?? '');

const competitiveDock = (profile: CompetitiveProfile) =>
  renderToStaticMarkup(
    createElement(CompetitiveLobby, {
      navigate: () => undefined,
      active: true,
      profile,
      name: 'Luis',
      onNeedName: () => undefined,
      onPreview: () => undefined,
      leftTable: null,
    }),
  );

describe('corner HUD', () => {
  it('never sets a number and its unit as one string; the clay chip stands for the word Chips', () => {
    const html = topBar('competitive', { bankroll: 5_000, rp: 46 });
    expect(html).toMatch(/src="\/assets\/chips\/clay-5\.webp"[^>]*\/><span class="lc-num tabular-nums" data-qa="bankroll">5\.000<\/span><span class="lc-qty-unit lc-visually-hidden">Chips</);
    expect(html).toMatch(/>46<\/span><span class="lc-qty-unit">RP</);
    for (const t of monoTexts(html)) expect(t, t).not.toMatch(/RP|Chips|Coins|\s/);
    expect(html).toContain('width="22" height="22" alt="Bronze"');
  });

  it('shows a guest neither RP nor a league, and no number without its unit', () => {
    const html = topBar('casual', { bankroll: 4_940, rp: null });
    expect(html).not.toContain('>RP<');
    expect(html).not.toContain('alt="Bronze"');
    expect(monoTexts(html)).toEqual(['4.940']);
  });
});

describe('competitive as an asymmetric game menu', () => {
  const html = competitiveDock(createDefaultProfile());

  it('lists the four stakes as plain type with 20px emblems and compact blinds', () => {
    expect(count(html, 'role="radio"')).toBe(4);
    for (const t of COMPETITIVE_TIERS) {
      expect(html).toContain(`data-qa="tier-${t.id}"`);
      expect(html).toContain(`>${t.smallBlind}/${t.bigBlind}<`);
    }
    expect(count(html, 'width="20" height="20"')).toBe(4);
    expect(html).not.toContain('lc-rail');
  });

  it('keeps locked stakes legible and clickable for the table preview', () => {
    expect(count(html, 'class="lc-tier is-locked"')).toBe(3);
    expect(html).not.toMatch(/data-qa="tier-[a-z]+"[^>]*disabled/);
  });

  it('shows the chosen stake monumentally, with one calm meta line and the washi action', () => {
    expect(html).toMatch(/data-qa="hero-blinds"[^>]*><span class="lc-num">10<\/span><span class="lc-hero-slash"[^>]*>\/<\/span><span class="lc-num">20<\/span>/);
    expect(html).toContain('Pflicht-Hände');
    expect(html).toMatch(/>2,0×<\/span> RP</);
    expect(html).toMatch(/data-qa="buyin-value">1\.500<\/span><span class="lc-qty-unit">Chips</);
    expect(html).toMatch(/data-qa="competitive-start"[^>]*>Platz nehmen</);
    expect(html).not.toContain('type="range"');
  });

  it('a profile with enough RP and bankroll sees no lock at all', () => {
    const rich = competitiveDock({ ...createDefaultProfile(), bankroll: 200_000, rp: 1_700 });
    expect(count(rich, 'class="lc-tier is-locked"')).toBe(0);
    expect(count(rich, 'kc-line-icon--lock')).toBe(0);
  });

  it('offers new chips for RP where the chips are gone, and for free only without RP', () => {
    const start = (page: string) => /data-qa="competitive-start"([^>]*)>(.*?)<\/button>/.exec(page)!;
    const broke = competitiveDock({ ...createDefaultProfile(), bankroll: 400, rp: 40 });
    expect(broke).toMatch(/data-qa="refill-note".*2\.000.*Chips.*5.*RP/);
    expect(start(broke)[2]).toBe('Chips auffüllen');
    expect(start(broke)[1]).not.toContain('disabled');
    const poor = { ...createDefaultProfile(), bankroll: 400, rp: 4 };
    expect(start(competitiveDock(poor))[2]).toBe('Kostenlos auffüllen');
    const waiting = competitiveDock({ ...poor, lastDailyReloadAt: Date.now() - 1000 });
    expect(waiting).toContain('Kostenlos auffüllen in');
    expect(start(waiting)[1]).toContain('disabled');
    expect(html).not.toContain('data-qa="refill-note"');
  });

  it('says at a stake below the own league that wins count half', () => {
    const silver = competitiveDock({ ...createDefaultProfile(), rp: 340 });
    expect(silver).toContain('data-qa="below-league"');
    expect(silver).toMatch(/>1,0×<\/span> RP</);
    expect(html).not.toContain('data-qa="below-league"');
  });

  it('a running pause shows a countdown with the lock in the action', () => {
    const paused = competitiveDock({ ...createDefaultProfile(), competitiveLockedUntil: Date.now() + 5 * 60_000 });
    expect(paused).toContain('data-qa="competitive-lock"');
    expect(paused).toMatch(/data-qa="competitive-start"[^>]*disabled[^>]*>.*\d\d:\d\d/);
  });
});

describe('season ranking', () => {
  it('the ranking is a row list, not a table; the own row is marked', () => {
    const fresh = renderToStaticMarkup(createElement(SeasonLeaderboard, { profile: createDefaultProfile(), name: 'Luis' }));
    expect(fresh).toContain('du noch ohne Platz');
    expect(count(fresh, 'class="lc-row is-you"')).toBe(0);
    expect(fresh).toMatch(/>0<\/span><span class="lc-qty-unit">RP</);
    const profile = { ...createDefaultProfile(), rp: 40, handsPlayed: 60, sessionsPlayed: 3 };
    const html = renderToStaticMarkup(createElement(SeasonLeaderboard, { profile, name: 'Luis' }));
    expect(html).toContain('Saison 1');
    expect(html).not.toContain('<table');
    expect(count(html, 'role="columnheader"')).toBe(6);
    expect(count(html, 'class="lc-row is-you"')).toBe(1);
  });
});
