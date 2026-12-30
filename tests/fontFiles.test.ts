import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const FOLDER = new URL('../public/assets/fonts/', import.meta.url);

/** The tables WOFF2 writes as a number (https://www.w3.org/TR/WOFF2/#table_dir_format), only those asked for here by name. */
const KNOWN: Record<number, string> = { 0: 'cmap', 10: 'glyf', 11: 'loca', 47: 'fvar', 48: 'gvar' };

/** The names of the tables in a WOFF2 file. */
function tables(file: Buffer): string[] {
  expect(file.toString('latin1', 0, 4)).toBe('wOF2');
  let at = 48;
  const number = () => {
    let value = 0;
    for (;;) {
      const byte = file[at++];
      value = value * 128 + (byte & 127);
      if (byte < 128) return value;
    }
  };
  return Array.from({ length: file.readUInt16BE(12) }, () => {
    const flags = file[at++];
    const index = flags & 63;
    let name = KNOWN[index] ?? `#${index}`;
    if (index === 63) {
      name = file.toString('latin1', at, at + 4);
      at += 4;
    }
    number();
    const version = flags >> 6;
    if (name === 'glyf' || name === 'loca' ? version !== 3 : version !== 0) number();
    return name;
  });
}

describe('font files of our own', () => {
  const fonts = readdirSync(FOLDER).filter((name) => name.endsWith('.woff2'));

  it('there are some', () => expect(fonts).not.toEqual([]));

  it.each(fonts)('%s shows its weights in Safari too: a font with variable weight carries the table STAT', (name) => {
    const inside = tables(readFileSync(new URL(name, FOLDER)));
    expect(inside).toContain('cmap');
    if (inside.includes('fvar')) expect(inside).toContain('STAT');
  });
});
