import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cardSrc } from '../src/components/common/game';
import { chooseSuitColors, chosenSuitColors } from '../src/cosmetics/suitColors';
import type { CardCode } from '../shared/types/protocol';

const codes = [...'SHDC'].flatMap((s) => [...'AKQJT98765432'].map((r) => `${r}${s}` as CardCode));
const svg = (code: CardCode, colors: 'classic' | 'four') => fs.readFileSync(`public${cardSrc(code, colors)}`, 'utf8');
/** Rank and suits stand in one group with one ink (scripts/build-cards.py). */
const inks = (text: string) => [...text.matchAll(/<g fill="(#\w{6})">/g)].map((m) => m[1]);

describe('card colours', () => {
  it('classic has two inks, four colours has four', () => {
    const used = (colors: 'classic' | 'four') => new Set(codes.map((c) => inks(svg(c, colors)).join()));
    expect(used('classic').size).toBe(2);
    expect(used('four').size).toBe(4);
    expect(inks(svg('7D', 'classic'))).toEqual(inks(svg('7H', 'classic')));
    expect(inks(svg('7C', 'classic'))).toEqual(inks(svg('7S', 'classic')));
  });

  it('both draw the same card, only the ink differs', () => {
    const drawing = (text: string) => inks(text).reduce((t, ink) => t.replaceAll(ink, 'ink'), text);
    for (const code of codes) expect(drawing(svg(code, 'classic'))).toBe(drawing(svg(code, 'four')));
  });

  it('nothing is chosen until the player chooses', () => {
    expect(chosenSuitColors()).toBeNull();
    chooseSuitColors('four');
    expect(chosenSuitColors()).toBe('four');
  });
});
