import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const stylesDir = resolve(__dirname, '../src/styles');
const styles = new Map(
  readdirSync(stylesDir)
    .filter((name) => name.endsWith('.css'))
    .map((name) => [name, readFileSync(join(stylesDir, name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')]),
);

const scriptText = readdirSync(resolve(__dirname, '../src'), { recursive: true, encoding: 'utf8' })
  .filter((name) => /\.tsx?$/.test(name))
  .map((name) => readFileSync(resolve(__dirname, '../src', name), 'utf8'))
  .join('\n');

/** Drawn things keep their own colours: tomatoes, win moments, and the marks of Google and Discord. */
const ARTWORK_FILES = new Set(['stickers.css', 'cosmetics.css']);
const isBrandRule = (line: string) => line.includes('.lc-signin.');
/** A registered property needs a plain start value, a token is not allowed there. */
const isStartValue = (line: string) => line.includes('initial-value:');

describe('design tokens', () => {
  it('every custom property that is read is also set somewhere', () => {
    const css = [...styles.values()].join('\n');
    const set = new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/g), ...css.matchAll(/@property\s+(--[a-z0-9-]+)/g)].map((m) => m[1]));
    const read = new Set([...css.matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1]));
    expect([...read].filter((name) => !set.has(name) && !scriptText.includes(`'${name}'`))).toEqual([]);
  });

  it('colours have a name in design-tokens.css', () => {
    const loose: string[] = [];
    for (const [name, css] of styles) {
      if (name === 'design-tokens.css' || ARTWORK_FILES.has(name)) continue;
      for (const line of css.replace(/url\("[^"]*"\)/g, '').split('\n')) {
        if (isBrandRule(line) || isStartValue(line)) continue;
        const hex = line.match(/#[0-9a-fA-F]{6}\b/g);
        if (hex?.length) loose.push(`${name}: ${line.trim()}`);
        // Shares of a named colour are mixed from it. Plain black shadow and plain white light need no name.
        for (const [part, r, g, b] of line.matchAll(/rgba?\((\d+),\s*(\d+),\s*(\d+)[^)]*\)/g)) if (!(r === g && g === b && (r === '0' || r === '255'))) loose.push(`${name}: ${part}`);
      }
    }
    // The card back repeats its inlined picture's ground colour.
    expect(loose).toEqual(['cards.css: background: #1B2A3C']);
  });

  it('a layer number stands in one of the two lists, inside a piece only 1, 2 and 3', () => {
    const loose: string[] = [];
    for (const [name, css] of styles) {
      if (name === 'design-tokens.css' || name === 'table.css') continue;
      for (const match of css.matchAll(/z-index:\s*(\d+)/g)) if (Number(match[1]) > 3) loose.push(`${name}: ${match[0]}`);
    }
    expect(loose).toEqual([]);
  });
});
