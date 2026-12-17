import { describe, expect, it } from 'vitest';
import { BOT_NAMES, nameGroups } from '../party/botNames';
import { profileName } from '../party/botProfile';
import { balancing } from '../party/config/balancing.config';

const key = (s: string) => s.toLowerCase();

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

describe('bot display names', () => {
  it('offers a large pool in every bucket, keeps the configured examples and bucket weights', () => {
    expect(BOT_NAMES.length).toBeGreaterThan(5000);
    balancing.profiles.names.forEach((b, i) => {
      expect(nameGroups[i].weight).toBe(b.weight);
      expect(nameGroups[i].names.length).toBeGreaterThan(300);
      for (const ex of b.examples) expect(nameGroups[i].names).toContain(ex);
    });
  });

  it('keeps every name within 18 characters, printable and unique by lowercase key', () => {
    expect(new Set(BOT_NAMES.map(key)).size).toBe(BOT_NAMES.length);
    for (const n of BOT_NAMES) expect(n).toMatch(/^[A-Za-z0-9._]{2,18}$/);
  });

  it('rarely repeats names across tables', () => {
    const tables = Array.from({ length: 30 }, (_, t) => {
      const rng = seeded(1000 + t), used = new Set<string>();
      for (let s = 0; s < 5; s++) used.add(key(profileName(used, key, rng)));
      return [...used];
    });
    const all = tables.flat();
    // 150 seats over 30 tables: almost all distinct (the old pool of ~58 names repeated constantly).
    expect(new Set(all).size).toBeGreaterThan(140);
  });

  it('still avoids names already in use and falls back to suffixes when everything is taken', () => {
    const used = new Set(BOT_NAMES.map(key));
    const name = profileName(used, key, seeded(7));
    expect(used.has(key(name))).toBe(false);
    expect(name).toMatch(/_[a-z]+$/);
  });
});
