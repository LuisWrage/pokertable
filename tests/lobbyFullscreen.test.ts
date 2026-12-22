import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  createDefaultProfile,
  createLocalProfileRepository,
  normalizeProfile,
  PROFILE_STORAGE_KEY,
  type CompetitiveProfile,
  type KeyValueStorage,
} from '../src/competitive/profileStore';
import { COMPETITIVE_TIERS, getRank, getTier } from '../src/competitive/tiers';
import CompetitiveLobby, { tierLockReason } from '../src/components/competitive/CompetitiveLobby';
import SeasonLeaderboard from '../src/components/competitive/SeasonLeaderboard';
import { buyInStops, snapBuyIn } from '../src/components/lobby/BuyInScale';
import CosmeticShopView from '../src/components/lobby/CosmeticShopView';
import Lobby from '../src/components/lobby/Lobby';
import LobbyStageCanvas from '../src/components/lobby/LobbyStageCanvas';
import LobbyTopBar from '../src/components/lobby/LobbyTopBar';
import {
  commitPlayerName,
  isTableView,
  LOBBY_VIEW_KEY,
  LOBBY_VIEWS,
  MAX_PLAYER_NAME,
  PLAYER_NAME_KEY,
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
import { NAME_KEY } from '../src/hooks/useRoomConnection';
import { catalog } from '../src/config/catalog.config';
import { DECK_BACK_SRC } from '../src/cosmetics/loadout';

function memoryStorage(seed: Record<string, string> = {}): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(seed));
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
  };
}

const count = (html: string, needle: string) => html.split(needle).length - 1;
const chipTotal = (cols: ReturnType<typeof competitiveChipColumns>) => cols.reduce((n, c) => n + c.count, 0);

const topBar = (view: LobbyView, extra: Record<string, unknown> = {}) =>
  renderToStaticMarkup(
    createElement(LobbyTopBar, {
      view,
      onNavigate: () => undefined,
      bankroll: 5_000,
      coins: 0,
      rank: getRank('bronze'),
      rp: 0,
      name: 'Luis',
      onCommitName: () => undefined,
      ...extra,
    }),
  );

describe('flat four-point navigation', () => {
  it('has exactly Casual, Competitive, Rangliste, Shop in this order', () => {
    expect(LOBBY_VIEWS.map((v) => v.label)).toEqual(['Casual', 'Competitive', 'Rangliste', 'Shop']);
    expect(LOBBY_VIEWS.map((v) => v.id)).toEqual(['casual', 'competitive', 'rangliste', 'shop']);
  });

  it('marks exactly the active destination and renders no second tab level', () => {
    for (const v of LOBBY_VIEWS) {
      const html = topBar(v.id);
      expect(count(html, 'aria-current="page"')).toBe(1);
      expect(html).toMatch(new RegExp(`aria-current="page"[^>]*><span class="lc-nav-word">${v.label}<`));
      expect(count(html, 'class="lc-nav-item')).toBe(4);
      expect(html).not.toContain('role="tablist"');
    }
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
    expect(readLobbyView(null)).toBe('casual');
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

describe('inline player name', () => {
  it('stands as plain type until it is clicked: no input in the top line', () => {
    const html = topBar('competitive');
    expect(html).not.toContain('<input');
    expect(html).toMatch(/<button[^>]*data-qa="name"[^>]*>Luis<\/button>/);
  });

  it('turns into one underlined inline edit while editing', () => {
    const html = topBar('competitive', { initialEditing: true });
    expect(count(html, '<input')).toBe(1);
    expect(html).toContain('class="lc-name-edit"');
    expect(html).toContain(`maxLength="${MAX_PLAYER_NAME}"`);
    expect(html).not.toContain('data-qa="name"');
  });

  it('shares its storage key with the casual join dialog', () => {
    expect(PLAYER_NAME_KEY).toBe(NAME_KEY);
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
    expect(storage.data.get(PLAYER_NAME_KEY)).toBe('Luis W.');
    expect(repo.load().displayName).toBe('Luis W.');
    expect(readPlayerName(storage, repo.load())).toBe('Luis W.');
  });

  it('treats an empty edit as a cancel and caps the length', () => {
    const storage = memoryStorage({ [PLAYER_NAME_KEY]: 'Luis' });
    let touched = 0;
    expect(commitPlayerName('   ', 'Luis', storage, () => void touched++)).toBe('Luis');
    expect(touched).toBe(0);
    expect(storage.data.get(PLAYER_NAME_KEY)).toBe('Luis');
    const long = commitPlayerName('x'.repeat(40), 'Luis', storage, () => undefined);
    expect(long).toHaveLength(MAX_PLAYER_NAME);
  });

  it('falls back to the competitive profile name when no casual name is stored', () => {
    expect(readPlayerName(memoryStorage(), { displayName: 'Mara' })).toBe('Mara');
    expect(readPlayerName(null, { displayName: '' })).toBe('');
  });
});

describe('the table reacts to tier and buy-in', () => {
  it('every tier weaves its own name and blinds into the felt', () => {
    const signets = COMPETITIVE_TIERS.map((t) => {
      const s = stageSceneFor('competitive', { tierId: t.id, buyIn: t.minBuyIn, locked: false }, DEFAULT_CASUAL_PREVIEW);
      return `${s.signetName} · ${s.signetBlinds}`;
    });
    expect(signets).toEqual(['Basalt · 10/20', 'Aizome · 25/50', 'Hinoki · 100/200', 'Shogun · 250/500']);
  });

  it('every tier lays different chips and its own light tint on the table', () => {
    const scenes = COMPETITIVE_TIERS.map((t) => stageSceneFor('competitive', { tierId: t.id, buyIn: t.minBuyIn, locked: false }, DEFAULT_CASUAL_PREVIEW));
    expect(new Set(scenes.map((s) => chipSignature(s.chips))).size).toBe(4);
    expect(scenes.map((s) => s.tint)).toEqual(COMPETITIVE_TIERS.map((t) => t.accentColor));
    // Fuller and more valuable from Basalt up to Shogun.
    const totals = scenes.map((s) => chipTotal(s.chips));
    expect(totals).toEqual([...totals].sort((a, b) => a - b));
    expect(new Set(totals).size).toBe(4);
    expect(scenes[3]!.chips.length).toBeGreaterThan(scenes[0]!.chips.length);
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
    expect(locked.signetName).toBe('Shogun');
  });

  it('Casual shows open cards and follows blinds and seats', () => {
    const a = stageSceneFor('casual', DEFAULT_COMPETITIVE_PREVIEW, { smallBlind: 5, bigBlind: 10, stackBB: 100, seats: 6 });
    const b = stageSceneFor('casual', DEFAULT_COMPETITIVE_PREVIEW, { smallBlind: 50, bigBlind: 100, stackBB: 300, seats: 9 });
    expect(a.mode).toBe('casual');
    expect(a.cards).toBe('open');
    expect(a.tint).toBeNull();
    expect(a.signetBlinds).toBe('5/10');
    expect(b.signetBlinds).toBe('50/100');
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
    expect(low.html).toContain('data-stage-signet="Basalt · 10/20"');
    expect(shogun.html).toContain('data-stage-signet="Shogun · 250/500"');
    expect(shogun.html).toContain('data-stage-cards="hidden"');
    expect(shogun.html).toContain('is-locked');
    // Real ChipStack sprites, one clay disc per chip.
    expect(count(low.html, 'class="kyoto-chip-disc"')).toBe(chipTotal(low.scene.chips));
    expect(count(high.html, 'class="kyoto-chip-disc"')).toBe(chipTotal(high.scene.chips));
    expect(count(high.html, 'class="kyoto-chip-disc"')).toBeGreaterThan(count(low.html, 'class="kyoto-chip-disc"'));
    expect(low.html).toContain('data-chips="playerStack"');
    expect(low.html).toContain('/assets/chips/clay-100.webp');
    expect(low.html).toContain('/assets/cards/4color/AS.svg');
    expect(low.html).toContain('/assets/cards/4color/KD.svg');
  });

  it('stools start at the player place bottom centre and stay around the oval', () => {
    for (const n of [2, 4, 6, 8, 9]) {
      const slots = stoolSlots(n);
      expect(slots).toHaveLength(n);
      expect(slots[0]!.x).toBeCloseTo(50, 1);
      expect(slots[0]!.y).toBeGreaterThan(100);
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

describe('coins in the competitive profile', () => {
  it('new profiles start with 0 coins', () => {
    expect(createDefaultProfile().coins).toBe(0);
  });

  it('migrates a stored profile from before the coins field to 0 and keeps everything else', () => {
    const legacy = {
      playerId: 'p-legacy',
      displayName: 'Luis',
      bankroll: 7_250,
      lastDailyReloadAt: null,
      rp: 412,
      seasonId: 'S1',
      sessionsPlayed: 9,
      handsPlayed: 240,
      netBbTotal: 61.5,
      earlyLeaveTimestamps: [],
      competitiveLockedUntil: null,
      ratholingLocks: {},
      openSession: null,
    };
    const storage = memoryStorage({ [PROFILE_STORAGE_KEY]: JSON.stringify(legacy) });
    const repo = createLocalProfileRepository(storage, () => 5_000);
    const loaded = repo.load();
    expect(loaded.coins).toBe(0);
    expect(loaded).toMatchObject(legacy);
    // The migrated field is written back with the next save and survives a reload.
    repo.save({ ...loaded, coins: 120 });
    expect(JSON.parse(storage.data.get(PROFILE_STORAGE_KEY)!).coins).toBe(120);
    expect(repo.load().coins).toBe(120);
  });

  it('repairs broken coin values', () => {
    expect(normalizeProfile({ coins: 'viele' }, 0).coins).toBe(0);
    expect(normalizeProfile({ coins: -40 }, 0).coins).toBe(0);
    expect(normalizeProfile({ coins: 12.9 }, 0).coins).toBe(12);
    expect(normalizeProfile({ coins: Number.NaN }, 0).coins).toBe(0);
    expect(normalizeProfile(null, 0).coins).toBe(0);
  });

  it('ships the mon coin icon', () => {
    const svg = readFileSync(resolve('public/assets/ui/icons/coin.svg'), 'utf8');
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('<rect');
    expect(topBar('casual')).toContain('/assets/ui/icons/coin.svg');
  });
});

describe('Atelier (equip phase, luis 2026-12-21)', () => {
  it('shows every catalog item on a shelf or in the catalog list (decks, frames, chips, wins, stickers, throws, badges, titles, floor)', () => {
    const html = renderToStaticMarkup(createElement(CosmeticShopView));
    expect(count(html, 'data-qa="equip-deck-')).toBe(8);
    expect(count(html, 'data-qa="equip-frame-')).toBe(7);
    expect(count(html, 'data-qa="equip-chips-')).toBe(5);
    expect(count(html, 'data-qa="equip-win-')).toBe(4);
    expect(count(html, 'data-qa="equip-throw-')).toBe(6);
    expect(count(html, 'data-qa="equip-badge-')).toBe(8);
    expect(count(html, 'data-qa="equip-title-')).toBe(3);
    expect(count(html, 'data-qa="equip-background-')).toBe(2);
    expect(count(html, 'data-qa="emote-slot-')).toBe(8);
    expect(count(html, 'data-qa="emote-')).toBeGreaterThanOrEqual(18 + 8);
    // The two original stickers keep their tray names (Schwitzen, Nachdenken).
    for (const i of catalog.filter((c) => c.id !== 'emote_sweat' && c.id !== 'emote_think')) expect(html).toContain(i.nameDe.replace('&', '&amp;'));
    expect(html).toContain('role="radiogroup"');
    expect(html).not.toContain('<svg');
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
    // Locked pieces can still be tapped to look at them in the try-on; they show the lock, never "Tragen".
    expect(html).toMatch(/class="lc-fach is-locked"[^>]*data-qa="equip-frame-frame_weekpass_gold"/);
    expect(html).toMatch(/data-qa="equip-frame-frame_weekpass_gold"[^>]*>(?:(?!<\/button>).)*Wochenpass/s);
  });
});

/* ------------------------------------------------------------------------------------------ */
/* Game-screen laws (luis, 2026-12-16): no boxes, no bars, no monospace gaps, no seat toggle   */
/* ------------------------------------------------------------------------------------------ */

const css = readFileSync(resolve('src/styles/lobbyCraft.css'), 'utf8');
/** One CSS rule body by its exact selector (first match). */
const rule = (selector: string): string => {
  const at = css.indexOf(`\n${selector} {`);
  expect(at, selector).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf('}', at));
};
/** Text of every mono span in a piece of markup. */
const monoTexts = (html: string) => [...html.matchAll(/<span class="lc-num[^"]*"[^>]*>([^<]*)<\/span>/g)].map((m) => m[1] ?? '');

const competitiveDock = (profile: CompetitiveProfile) =>
  renderToStaticMarkup(
    createElement(CompetitiveLobby, {
      navigate: () => undefined,
      active: true,
      profile,
      update: () => profile,
      name: 'Luis',
      onNeedName: () => undefined,
      onPreview: () => undefined,
    }),
  );

describe('corner HUD without a bar', () => {
  it('floats on the room: no background, no border, 64px, the specified side padding', () => {
    const top = rule('.lc-top');
    expect(top).toContain('height: 64px');
    expect(top).toContain('padding: 0 clamp(20px, 3.5vw, 44px)');
    expect(top).not.toMatch(/background|border/);
    expect(rule('.lc-dock-wrap')).not.toMatch(/background|border/);
    expect(css).not.toMatch(/\n\.lc-dock \{[^}]*(background|border)/);
  });

  it('marks the active room only with a 2px washi stroke under the word', () => {
    const stroke = rule('.lc-nav-word::after');
    expect(stroke).toContain('height: 2px');
    expect(stroke).toContain('background: var(--lc-washi)');
    expect(rule('.lc-nav-item')).toContain('color: rgba(240, 234, 224, 0.48)');
    expect(rule('.lc-nav-item.is-active')).toContain('#F5EFE6');
  });

  it('never sets a number and its unit as one monospace string', () => {
    const html = topBar('competitive', { bankroll: 5_000, rp: 46 });
    expect(html).toMatch(/data-qa="bankroll">5\.000<\/span><span class="lc-qty-unit">Chips</);
    expect(html).toMatch(/>46<\/span><span class="lc-qty-unit">RP</);
    for (const t of monoTexts(html)) expect(t, t).not.toMatch(/RP|Chips|Coins|\s/);
    expect(rule('.lc-qty')).toContain('gap: 4px');
    expect(rule('.lc-qty-unit')).toContain('font-family: var(--font-ui)');
    expect(html).toContain('width="22" height="22" alt="Bronze"');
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
    expect(rule('.lc-tier')).toMatch(/background: none;[\s\S]*border: 0;/);
    expect(rule('.lc-tier::before')).toMatch(/width: 2px;[\s\S]*background: var\(--tier-accent\)/);
  });

  it('keeps locked stakes legible and clickable for the table preview', () => {
    expect(count(html, 'class="lc-tier is-locked"')).toBe(3);
    expect(html).not.toMatch(/data-qa="tier-[a-z]+"[^>]*disabled/);
    expect(css).not.toMatch(/\.lc-tier\.is-locked[^{]*\{[^}]*opacity/);
  });

  it('shows the chosen stake monumentally, with one calm meta line and the washi action', () => {
    expect(html).toMatch(/data-qa="hero-blinds"[^>]*><span class="lc-num">10<\/span><span class="lc-hero-slash"[^>]*>\/<\/span><span class="lc-num">20<\/span>/);
    expect(html).toContain('Orbits Pflicht');
    expect(html).toMatch(/>1,0×<\/span><span class="lc-qty-unit">RP</);
    expect(html).toMatch(/data-qa="buyin-value">1\.500<\/span><span class="lc-qty-unit">Chips</);
    expect(html).toMatch(/data-qa="competitive-start"[^>]*>Platz nehmen</);
    expect(html).not.toContain('type="range"');
    expect(rule('.lc-hero-blinds')).toContain('font-size: 38px');
    const cta = rule('.lc-cta');
    for (const decl of ['min-width: 180px', 'height: 46px', 'padding: 0 32px', 'background: #EAE2D2', 'border-radius: 3px', 'color: #111318', 'font-weight: 700']) {
      expect(cta).toContain(decl);
    }
    expect(cta).not.toContain('width: 100%');
  });

  it('a profile with enough RP and bankroll sees no lock at all', () => {
    const rich = competitiveDock({ ...createDefaultProfile(), bankroll: 200_000, rp: 1_700 });
    expect(count(rich, 'class="lc-tier is-locked"')).toBe(0);
    expect(count(rich, 'kc-line-icon--lock')).toBe(0);
  });

  it('offers the daily reload as a direct link below 1.000 chips', () => {
    const broke = competitiveDock({ ...createDefaultProfile(), bankroll: 400 });
    expect(broke).toContain('data-qa="daily-reload"');
    expect(broke).toContain('Tages-Reload');
    expect(broke).toContain('+1.500');
    expect(html).not.toContain('data-qa="daily-reload"');
  });

  it('a running pause shows a countdown with the lock in the action', () => {
    const paused = competitiveDock({ ...createDefaultProfile(), competitiveLockedUntil: Date.now() + 5 * 60_000 });
    expect(paused).toContain('data-qa="competitive-lock"');
    expect(paused).toMatch(/data-qa="competitive-start"[^>]*disabled[^>]*>.*\d\d:\d\d/);
  });
});

describe('reading views stand free in front of the dimmed room', () => {
  it('dims the room to brightness 0.28 and scale 0.985', () => {
    expect(css).toContain('.lc-stage.is-dimmed .lc-room { filter: brightness(0.28); transform: scale(0.985); }');
    expect(rule('.lc-signet')).toContain('opacity: 0.14');
  });

  it('Rangliste and Shop have no sheet behind them', () => {
    const sheet = rule('.lc-sheet');
    expect(sheet).not.toMatch(/background|border|box-shadow/);
    expect(sheet).toContain('min(820px, 100%)');
    expect(rule('.lc-shop')).toContain('min(960px, 100%)');
    expect(rule('.lc-sheet-title')).toContain('font-size: 32px');
    expect(rule('.lc-exhibit')).not.toMatch(/background|gradient/);
    expect(css).not.toContain('.lc-exhibit::after');
  });

  it('the ranking is a row list with hairlines; the own row carries a 2px washi stroke', () => {
    const fresh = renderToStaticMarkup(createElement(SeasonLeaderboard, { profile: createDefaultProfile(), name: 'Luis' }));
    expect(fresh).toContain('du noch ohne Platz');
    expect(count(fresh, 'class="lc-row is-you"')).toBe(0);
    expect(fresh).toMatch(/>0<\/span><span class="lc-qty-unit">RP</);
    const profile = { ...createDefaultProfile(), rp: 40, handsPlayed: 60, sessionsPlayed: 3 };
    const html = renderToStaticMarkup(createElement(SeasonLeaderboard, { profile, name: 'Luis' }));
    expect(html).toContain('Season 1');
    expect(html).not.toContain('<table');
    expect(count(html, 'role="columnheader"')).toBe(6);
    expect(count(html, 'class="lc-row is-you"')).toBe(1);
    expect(rule('.lc-row.is-you')).toContain('inset 2px 0 0 var(--lc-washi)');
    expect(rule('.lc-row')).not.toMatch(/background|border-radius/);
  });

  it('the Atelier draws no inline svg of its own', () => {
    const src = readFileSync(resolve('src/components/lobby/CosmeticShopView.tsx'), 'utf8');
    expect(src).not.toContain('<svg');
  });
});

describe('stack read-out on the seat no longer switches chips / BB', () => {
  const read = (p: string) => readFileSync(resolve(p), 'utf8');

  it('the seat and the table have no toggle prop left', () => {
    for (const file of ['src/components/table/Seat.tsx', 'src/components/table/TableStage.tsx', 'src/components/mobile/MobilePortraitTable.tsx']) {
      expect(read(file), file).not.toContain('onToggleBB');
    }
    expect(read('src/components/table/Seat.tsx')).not.toMatch(/<button[^>]*\n?[^>]*kyoto-player-stack/);
    expect(read('src/styles/table.css')).not.toContain('button.kyoto-player-stack');
  });

  it('the switch stays in the top-left HUD (desktop plaque and phone HUD)', () => {
    expect(read('src/components/hud/CornerPlaque.tsx')).toContain('onClick={onToggleBB}');
    expect(read('src/components/mobile/MobileTopHud.tsx')).toContain('onClick={onToggleBB}');
  });

  it('a click anywhere in the own name circle still opens the sticker menu', () => {
    const seat = read('src/components/table/Seat.tsx');
    expect(seat).toContain('onOwnClick(');
    expect(seat).not.toContain('stopPropagation');
  });
});
