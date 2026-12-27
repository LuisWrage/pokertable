import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DUR, EASE } from '../src/components/ui/motion';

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

/** What lies on the cloth is measured in shares of the table (DESIGN.md 14): pixels may stand inside calc(), min() and clamp(). */
const TABLE_FILES = new Set(['cards.css', 'cosmetics.css', 'handStatus.css', 'landscape.css', 'portraitTable.css', 'seats.css', 'stickers.css', 'table.css', 'threeCards.css']);

/**
 * Files that nobody has rebuilt yet, with the number of loose values they still have. A number only falls: whoever
 * tidies a file writes the new number here, and at 0 takes the line out. A line that is taken out prints what is left.
 */
const TO_DO: Record<string, number> = {
  'account.css': 21,
  'actionConsole.css': 29,
  'cards.css': 21,
  'challenges.css': 35,
  'competitive.css': 7,
  'competitiveTable.css': 17,
  'cosmetics.css': 28,
  'croupier.css': 16,
  'drawers.css': 77,
  'edge-glow.css': 9,
  'evening.css': 41,
  'handStatus.css': 28,
  'hud.css': 32,
  'landscape.css': 4,
  'landscapeHud.css': 17,
  'lobbyCraft.css': 17,
  'lobbyMenu.css': 52,
  'lobbyPhone.css': 51,
  'lobbyReading.css': 41,
  'lobbyTop.css': 18,
  'portrait.css': 12,
  'portraitDock.css': 33,
  'portraitTable.css': 29,
  'publicCasual.css': 6,
  'replay.css': 32,
  'seats.css': 59,
  'social.css': 80,
  'stickers.css': 2,
  'suitChoice.css': 5,
  'summary.css': 31,
  'table.css': 16,
  'tableSetup.css': 53,
  'tableSwipe.css': 3,
  'threeCards.css': 7,
  'tournament.css': 5,
};

/** Without the tokens and the safe areas in it */
const bare = (value: string) => value.replace(/(?:var|env)\((?:[^()]|\([^()]*\))*\)/g, '');
/** Without calc(...), min(...), clamp(...) and everything inside */
const withoutMaths = (value: string) => {
  let out = value;
  for (let last = ''; last !== out; ) {
    last = out;
    out = out.replace(/(?:calc|min|max|clamp)\([^()]*\)/g, '');
  }
  return out;
};
/** Lengths in px or rem from `from` on, plus or minus. 1px and 2px are strokes and optical corrections. */
const lengths = (value: string, from: number) => [...value.matchAll(/(?<![\w.#-])-?\d*\.?\d+(?:px|rem)\b/g)].filter(([n]) => Math.abs(parseFloat(n)) >= from);
/** 0s and 1ms are the ways to write "no time at all". */
const times = (value: string) => [...value.matchAll(/(?<![\w.#-])(\d*\.?\d+)(m?)s\b/g)].filter(([, n, milli]) => parseFloat(n) * (milli ? 1 : 1000) > 1);
const COLOUR = /#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|oklch)a?\(/i;

/** Is the value of this property one that has a token? */
function isLoose(property: string, value: string, file: string): boolean {
  const own = bare(value);
  const measured = TABLE_FILES.has(file) ? withoutMaths(own) : own;
  if (property === 'font') return /\d|bold/.test(own);
  if (property === 'font-size') return lengths(measured, 0).length > 0;
  if (property === 'font-weight') return /\d|bold|light/.test(own);
  if (/^border(-\w+)*-radius$/.test(property)) return lengths(measured, 0.1).length > 0;
  if (/^(?:row-|column-)?gap$|^(?:padding|margin)(?:-|$)/.test(property)) return lengths(measured, 3).length > 0;
  if (ARTWORK_FILES.has(file)) return false;
  if (/^(?:box|text)-shadow$/.test(property) || (property === 'filter' && value.includes('drop-shadow'))) return COLOUR.test(own) || lengths(measured, 3).length > 0;
  if (/^(?:transition|animation)(?:-|$)/.test(property)) return times(own).length > 0 || own.includes('cubic-bezier');
  return false;
}

/** `selector { property: value }` for every declaration with a value that should be a token. */
function looseValues(file: string, css: string): string[] {
  const found: string[] = [];
  // Font files describe themselves in numbers, and a picture inside url() has a language of its own.
  const rules = css.replace(/@font-face\s*\{[^}]*\}/g, '').replace(/url\((?:"[^"]*"|'[^']*'|[^)]*)\)/g, 'url()');
  for (const [, selector, body] of rules.matchAll(/([^{};]*)\{([^{}]*)\}/g)) {
    for (const part of body.split(';')) {
      const colon = part.indexOf(':');
      const property = part.slice(0, colon).trim();
      const value = part.slice(colon + 1).trim();
      if (colon > 0 && isLoose(property, value, file)) found.push(`${selector.trim().replace(/\s+/g, ' ')} { ${property}: ${value.replace(/\s+/g, ' ')} }`);
    }
  }
  return found;
}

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

  it('type, corners, shadows, times and spacing come from design-tokens.css', () => {
    const wrong: string[] = [];
    for (const [file, css] of styles) {
      if (file === 'design-tokens.css') continue;
      const loose = looseValues(file, css);
      const allowed = TO_DO[file] ?? 0;
      if (loose.length > allowed) wrong.push(`${file} has ${loose.length} loose values, ${allowed} are allowed. Take a token from design-tokens.css, or name a measure of this one thing at the top of the file (--knob: 28px):\n  ${loose.join('\n  ')}`);
      if (loose.length < allowed) wrong.push(`${file} is down to ${loose.length} loose values. Well done: ${loose.length ? `write "'${file}': ${loose.length}"` : `take '${file}' out`} in TO_DO (tests/designTokens.test.ts).`);
    }
    for (const file of Object.keys(TO_DO)) if (!styles.has(file)) wrong.push(`${file} is gone: take it out of TO_DO (tests/designTokens.test.ts).`);
    expect(wrong.join('\n\n')).toBe('');
  });

  it('a style in a component carries no fixed type, corner, shadow or spacing either', () => {
    const src = resolve(__dirname, '../src');
    const loose = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.tsx'))
      .flatMap((name) =>
        [...readFileSync(join(src, name), 'utf8').matchAll(/\bstyle=\{\{[^}]*\}/g)]
          .filter(([style]) => /\b(?:fontSize|fontWeight|borderRadius|boxShadow|gap|padding\w*|margin\w*):\s*['"`]?-?(?:[3-9]|\d{2,})(?![\d.]*%)/.test(style))
          .map(([style]) => `${name}: ${style}`),
      );
    expect(loose).toEqual([]);
  });

  it('scripts move things with the times and curves of the stylesheet', () => {
    const tokens = styles.get('design-tokens.css')!;
    const token = (name: string) => tokens.match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1];
    for (const [name, seconds] of Object.entries(DUR)) expect(token(`dur-${name}`), name).toBe(`${Math.round(seconds * 1000)}ms`);
    for (const [name, curve] of Object.entries(EASE)) expect(token(`ease-${name}`), name).toBe(`cubic-bezier(${curve.join(', ')})`);
  });
});
