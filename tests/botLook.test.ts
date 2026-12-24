import { describe, expect, it } from 'vitest';
import { LOOK_LEVEL, botLook, lookForBot, lookSeed, rimForPersona, wearableBySlot, type LookLevel } from '../party/botLook';
import { REGULARS } from '../party/botNames';
import { createProfile } from '../party/botProfile';
import { KEEPSAKES } from '../src/challenges/keepsakes';
import { canEquip, throwItemId, type CosmeticLoadout, type ThrowId } from '../src/cosmetics/loadout';
import { buildSeasonLeaderboard } from '../src/competitive/seasonLeaderboard';
import { seasonFieldAt } from '../src/competitive/seasonField';
import { createSeededRng } from '../src/engine/botBrain';

const DEC = Date.parse('2026-12-21T20:00:00Z'); // no season running
const FEB = Date.parse('2027-02-10T20:00:00Z'); // winter season
const MAY = Date.parse('2027-05-10T20:00:00Z'); // sakura season

const pieces = (l: CosmeticLoadout) =>
  (Object.entries(l) as [string, string][]).map(([slot, v]) => (slot === 'throw' ? throwItemId(v as ThrowId) : v));

function levelOf(l: CosmeticLoadout): LookLevel {
  const n = pieces(l).length;
  return n === 0 ? 'none' : n === 1 ? 'one' : n <= 3 ? 'few' : 'full';
}

describe('bot looks (luis: "manche krass und manche weniger krass, manche nur 1")', () => {
  it('mixes bots that wear nothing, one piece, a few and a whole set', () => {
    const rng = createSeededRng(91);
    const count: Record<LookLevel, number> = { none: 0, one: 0, few: 0, full: 0 };
    const N = 4000;
    for (let i = 0; i < N; i++) {
      const p = createProfile(rng, 1, false);
      const look = lookForBot({ name: `Gen${i}`, playerId: `p-${i}-${Math.floor(rng() * 1e9)}`, regular: false, tier: p.inventory }, DEC);
      const level = levelOf(look);
      expect(level).toBe(LOOK_LEVEL[p.inventory]);
      count[level]++;
    }
    // balancing.profiles.inventoryPct: base 48 / emotes 15 + skinOrFrame 12 / regular 15 / pass 10
    for (const [k, share] of Object.entries({ none: 0.48, one: 0.27, few: 0.15, full: 0.1 })) {
      expect(Math.abs(count[k as LookLevel] / N - share), k).toBeLessThan(0.035);
    }
  });

  it('a whole-set look is loud: a set plus frame, card back, chip set and win moment', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const look = botLook('full', createSeededRng(seed), DEC);
      expect(look.frame && look.deck && look.chips && look.win, JSON.stringify(look)).toBeTruthy();
      expect(pieces(look).length).toBeGreaterThanOrEqual(4);
      expect(look).not.toHaveProperty('emotes');
      expect(look).not.toHaveProperty('background');
    }
  });

  it('bots only wear what a player can wear now (the gold pass frame aside), seasonal pieces only in season', () => {
    for (const now of [DEC, FEB, MAY]) {
      const seen = new Set<string>();
      for (let seed = 1; seed <= 1500; seed++) {
        for (const level of ['one', 'few', 'full'] as const) {
          for (const id of pieces(botLook(level, createSeededRng(seed * 7 + level.length), now))) {
            seen.add(id);
            expect(id === 'frame_weekpass_gold' || canEquip(id, now), `${id} at ${new Date(now).toISOString()}`).toBe(true);
          }
        }
      }
      for (const id of KEEPSAKES) expect(seen.has(id), id).toBe(false); // earned with an account, bots have none
      // every piece that can be worn shows up on some bot
      const pool = wearableBySlot(now);
      for (const [slot, ids] of Object.entries(pool)) {
        for (const v of ids) expect(seen.has(slot === 'throw' ? throwItemId(v as ThrowId) : v), v).toBe(true);
      }
      expect(seen.has('deck_yuki')).toBe(now === FEB);
      expect(seen.has('deck_sakura')).toBe(now === MAY);
    }
  });

  it('a regular always comes back in the same look, and regulars differ from each other', () => {
    const one = lookForBot({ name: REGULARS[3]!, playerId: 'a', regular: true, tier: 'base' }, DEC);
    const again = lookForBot({ name: REGULARS[3]!.toUpperCase(), playerId: 'b', regular: true, tier: 'pass' }, DEC);
    expect(again).toEqual(one);
    const levels = new Set<LookLevel>();
    const looks = new Set<string>();
    for (const name of REGULARS) {
      const look = lookForBot({ name, playerId: 'x', regular: true, tier: 'base' }, DEC);
      levels.add(levelOf(look));
      looks.add(JSON.stringify(look));
    }
    expect(levels).toEqual(new Set(['none', 'one', 'few', 'full']));
    expect(looks.size).toBeGreaterThan(REGULARS.length / 3);
  });

  it('a look comes from a fixed seed and never draws from the table random stream', () => {
    expect(lookSeed('Mina')).toBe(lookSeed('Mina'));
    expect(lookSeed('Mina')).not.toBe(lookSeed('Mino'));
    const a = lookForBot({ name: 'x', playerId: 'p-1', regular: false, tier: 'pass' }, DEC);
    expect(lookForBot({ name: 'y', playerId: 'p-1', regular: false, tier: 'pass' }, DEC)).toEqual(a);
  });

  it('a marked bot (BOT label in the title spot) wears no title', () => {
    for (let i = 0; i < 200; i++) {
      expect(lookForBot({ name: 'x', playerId: `p-${i}`, regular: false, tier: 'pass', explicit: true }, DEC)).not.toHaveProperty('title');
    }
  });

  it('a simulated player shows the rim of the league the Rangliste gives them, or the hinoki', () => {
    const rows = buildSeasonLeaderboard(null, seasonFieldAt(DEC));
    const rims = rows.filter((r) => r.rp > 0).map((r) => ({ want: `rim_${r.rank.id}`, rim: rimForPersona(r.name, DEC, 0).rim }));
    const worn = rims.filter((r) => r.rim);
    for (const { want, rim } of worn) expect(rim).toBe(want);
    expect(worn.length / rims.length).toBeGreaterThan(0.45);
    expect(worn.length / rims.length).toBeLessThan(0.75);
    // Somebody who is on no list has no league at a Casual table.
    expect(rimForPersona('Niemand Bekanntes', DEC, 0)).toEqual({});
  });
});
