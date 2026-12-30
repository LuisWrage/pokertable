import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DUR, EASE_GLIDE } from '../src/config/motion';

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

  it('a stylesheet only sets tokens again that exist', () => {
    const names = new Set([...styles.get('design-tokens.css')!.matchAll(/(--(?:text|space|weight|track|shadow|dur|radius)-[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
    const strange: string[] = [];
    for (const [name, css] of styles) for (const [, token] of css.matchAll(/(--(?:text|space|weight|track|shadow|dur|radius)-[a-z0-9-]+)\s*:/g)) if (!names.has(token)) strange.push(`${name}: ${token}`);
    expect(strange).toEqual([]);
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

  /** Pieces that lie on the table or are drawn: their measure is the table's (--s, cqw), their shadow and time their own. */
  const DRAWN =
    /\.kyoto-stage\b|\.kyoto-(wm|win-moment|edge)|\.lc-(stage|felt|table|stool|card-|cards|exhibit|emote|hero-slash|try-(table|cards|stool|badge|name|throw))|\.croupier-(paper|sheet)|\.party-(stool|seat)|^@keyframes/;
  /** Letters pulled together so that a long number still fits its small place. */
  const SQUEEZED = /\.quick-size|\.is-(wide|mid|long|xlong)\b/;
  /** Not a distance but a sum with one: half a line's width, or what a tap area took from the row around it. */
  const SUMS = new Set(['.lc-cards img + img', '.lc-scale-tick', '.lc-board-line .lc-text-btn', '.lc-main', '.pw-figures > div', '.invite-window .pw-close']);

  /** Every declaration with the selector it stands under; inside keyframes that is "@keyframes". */
  function* declarations(css: string) {
    const open: string[] = [];
    let word = '';
    let depth = 0;
    for (const c of css) {
      if (c === '(') depth++;
      if (c === ')') depth--;
      if (depth || !'{};'.includes(c)) {
        word += c;
        continue;
      }
      const text = word.trim().replace(/\s+/g, ' ');
      word = '';
      if (c === '{') {
        open.push(text);
        continue;
      }
      const colon = text.indexOf(':');
      if (colon > 0) {
        const keyframes = open.some((line) => line.startsWith('@keyframes'));
        yield { prop: text.slice(0, colon).trim(), value: text.slice(colon + 1).trim(), selector: keyframes ? '@keyframes' : (open.at(-1) ?? '') };
      }
      if (c === '}') open.pop();
    }
  }

  const loose = (wrong: (prop: string, value: string, selector: string) => boolean) => {
    const found: string[] = [];
    for (const [name, css] of styles) {
      if (name === 'design-tokens.css') continue;
      for (const { prop, value, selector } of declarations(css)) if (wrong(prop, value, selector)) found.push(`${name}: ${selector} { ${prop}: ${value} }`);
    }
    return found;
  };

  it('a distance reads --space-*, a share of the stool stays a share', () => {
    expect(
      loose((prop, value, selector) => /^(gap|row-gap|column-gap|padding|margin)/.test(prop) && /[\d.]*[1-9]\d*px/.test(value) && !/cqw|var\(--s\)/.test(value) && !SUMS.has(selector)),
    ).toEqual([]);
  });

  it('a letter reads size, weight and spacing from the tokens', () => {
    expect(loose((prop, value) => /^font(-size)?$/.test(prop) && /\d(px|vw)/.test(value) && !/cqw|em\b|var\(--(s|type)\)|\d\/\d/.test(value)).filter((line) => !line.includes('.kyoto-stage .kyoto-win-plus {'))).toEqual([]);
    expect(loose((prop, value, selector) => prop === 'font-weight' && selector !== '@font-face' && /^\d/.test(value) && !DRAWN.test(selector))).toEqual([]);
    expect(loose((prop, value, selector) => prop === 'letter-spacing' && /[1-9]/.test(value) && !DRAWN.test(selector) && !SQUEEZED.test(selector))).toEqual([]);
  });

  it('a shadow of the interface has a name', () => {
    expect(loose((prop, value, selector) => /^(box|text)-shadow$/.test(prop) && /\d(px|cqw)/.test(value) && !DRAWN.test(selector))).toEqual([]);
  });

  it('a time and a curve of the interface have a name, 1ms and 0s switch a movement off', () => {
    expect(
      loose((prop, value, selector) => /^(transition|animation)/.test(prop) && /cubic-bezier|(?<![\w.-])(?!1ms|0m?s)[\d.]+m?s\b/.test(value) && !DRAWN.test(selector)),
    ).toEqual([]);
  });

  it('framer-motion moves in the same times as the stylesheets', () => {
    const tokens = styles.get('design-tokens.css')!;
    const seconds = (name: string) => Number(tokens.match(new RegExp(`--dur-${name}: (\\d+)ms`))?.[1]) / 1000;
    for (const name of ['fast', 'leave', 'base', 'slow', 'sheet'] as const) expect([name, DUR[name]]).toEqual([name, seconds(name)]);
    expect(tokens).toContain(`--ease-glide: cubic-bezier(${EASE_GLIDE.join(', ')})`);
  });
});
