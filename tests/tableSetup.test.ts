import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { activePassword, DEFAULT_SETUP, foldedSummary, hasThreeCards, STACK_STEPS_BB, stepStack } from '../src/components/lobby/tableSetup';
import { readRecentRooms, recordRecentRoom } from '../src/utils/recentRooms';

describe('table setup', () => {
  it('walks the start stack from 10 to 1.000 big blinds and stops at both ends', () => {
    const walk = (from: number, dir: 1 | -1) => {
      const seen = [from];
      for (let next = stepStack(from, dir); next !== null; next = stepStack(next, dir)) seen.push(next);
      return seen;
    };
    expect(walk(10, 1)).toEqual([...STACK_STEPS_BB]);
    expect(walk(1000, -1)).toEqual([...STACK_STEPS_BB].reverse());
    expect(STACK_STEPS_BB).toContain(DEFAULT_SETUP.stackBB);
  });

  it('says what the folded options are set to', () => {
    expect(foldedSummary(DEFAULT_SETUP)).toBe('25 s Bedenkzeit, ohne Passwort');
    expect(foldedSummary({ ...DEFAULT_SETUP, timer: 40, password: ' geheim ' })).toBe('40 s Bedenkzeit, mit Passwort');
    expect(foldedSummary({ ...DEFAULT_SETUP, isPublic: true, password: 'geheim' })).toBe('25 s Bedenkzeit');
    expect(foldedSummary({ ...DEFAULT_SETUP, fast: true })).toBe('25 s, kurze Pausen, ohne Passwort');
  });

  it('never locks a public table with a password typed before', () => {
    const setup = { ...DEFAULT_SETUP, password: ' geheim ' };
    expect(activePassword(setup)).toBe('geheim');
    expect(activePassword({ ...setup, isPublic: true })).toBe('');
  });
});

describe('three-card rule', () => {
  it('belongs to public tables only, also when it was switched on before', () => {
    expect(hasThreeCards(DEFAULT_SETUP)).toBe(false);
    expect(hasThreeCards({ ...DEFAULT_SETUP, isPublic: true, threeCards: true })).toBe(true);
    expect(hasThreeCards({ ...DEFAULT_SETUP, isPublic: false, threeCards: true })).toBe(false);
  });
});

describe('recent rooms', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) } });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('keeps own tables only, also when older entries hold public rounds', () => {
    window.localStorage.setItem('pokerclub:recent-rooms', JSON.stringify([{ code: 'CASUAL-4F2EEE2A', label: 'x', at: 2 }, { code: 'CLUB-8K4P9', label: '5/10 · 6 Plätze', at: 1 }]));
    recordRecentRoom('CASUAL-A27001CB', '5 / 10 · 6 Plätze');
    recordRecentRoom('CLUB-7HM3T-AB2CDE', '10/20 · 9 Plätze');
    expect(readRecentRooms(6).map((r) => r.code)).toEqual(['CLUB-7HM3T-AB2CDE', 'CLUB-8K4P9']);
  });
});
