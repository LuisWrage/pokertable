/**
 * How much of each picture changed between two runs of the gallery? For steps after which nothing may look different.
 *   node scripts/qa/pixel-diff.mjs <tag before> <tag after> [allowed share in percent, default 0]
 * Reads <QA_OUT>/<tag>/<scene>/<WxH>.png. A pixel counts when one channel moved by more than 8 of 255, less is noise of
 * the drawing. Pictures that changed land in <QA_OUT>/<tag after>-diff/ with the changed places in red.
 */
import { createRequire } from 'node:module';
import { mkdirSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const sharp = createRequire(import.meta.url)('sharp');
const NOISE = 8;
const [before, after, allowed = '0'] = process.argv.slice(2);
if (!after) throw new Error('usage: pixel-diff.mjs <tag before> <tag after> [allowed percent]');
const root = resolve(process.env.QA_OUT ?? '.claude/qa-screenshots');
const picturesOf = (tag) => readdirSync(join(root, tag), { recursive: true }).filter((name) => /\d+x\d+\.png$/.test(name));
const read = (file) => sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });

async function compare(name) {
  const [a, b] = await Promise.all([read(join(root, before, name)), read(join(root, after, name))]);
  const { width, height } = b.info;
  if (a.info.width !== width || a.info.height !== height) return { name, share: 100, note: 'other size' };
  let changed = 0;
  const marked = Buffer.from(b.data);
  for (let i = 0; i < b.data.length; i += 3) {
    if (Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2])) <= NOISE) continue;
    changed++;
    marked[i] = 255;
    marked[i + 1] = marked[i + 2] = 0;
  }
  if (changed) {
    const out = join(root, `${after}-diff`, name);
    mkdirSync(dirname(out), { recursive: true });
    await sharp(marked, { raw: { width, height, channels: 3 } }).png().toFile(out);
  }
  return { name, share: (100 * changed) / (width * height) };
}

const names = picturesOf(after);
const missing = names.filter((name) => !existsSync(join(root, before, name)));
const both = names.filter((name) => !missing.includes(name));
const results = [];
for (let i = 0; i < both.length; i += 6) results.push(...(await Promise.all(both.slice(i, i + 6).map(compare))));
const over = results.filter((r) => r.share > Number(allowed)).sort((x, y) => y.share - x.share);
for (const r of over) console.log(`${r.share.toFixed(3).padStart(8)} %  ${r.name}${r.note ? `  (${r.note})` : ''}`);
for (const name of missing) console.log(`   no picture before: ${name}`);
console.log(`${results.length} pictures compared, ${over.length} changed by more than ${allowed} %`);
process.exit(over.length ? 1 : 0);
