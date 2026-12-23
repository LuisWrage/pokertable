/**
 * Draws Floppy, the little croupier, and packs his movements into public/assets/croupier/ and src/croupier/figure.json.
 *   node scripts/build-floppy.mjs
 * The drawing itself is in scripts/floppy/ (ink.js: brush, figure.js: the figure, clips.js: the movements).
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'scripts/floppy');
const out = path.join(root, 'public/assets/croupier');
/** How tall he is in the sheets: 118 px on a phone with three pixels per point. */
const TALL_IN_SHEET = 354;
const SHEET_WIDTH = 4096;
const GAP = 2;

const server = http.createServer((request, response) => {
  const file = path.join(source, path.basename(request.url ?? ''));
  response.setHeader('content-type', request.url === '/' ? 'text/html' : 'text/javascript');
  response.end(request.url === '/' ? '<!doctype html><body>' : fs.readFileSync(file));
});
await new Promise((ready) => server.listen(0, ready));
const browser = await chromium.launch();

const pages = await Promise.all(Array.from({ length: 4 }, async () => {
  const page = await browser.newPage();
  page.on('pageerror', (error) => { throw error; });
  await page.goto(`http://localhost:${server.address().port}/`);
  await page.evaluate(async () => {
    window.figure = await import('/figure.js');
    window.clips = await import('/clips.js');
  });
  return page;
}));

const plan = await pages[0].evaluate(() => ({
  clips: Object.fromEntries(Object.entries(window.clips.CLIPS).map(([name, { frames, ...rest }]) => [name, { ...rest, count: frames.length }])),
  foot: window.figure.FOOT,
  tall: window.figure.TALL,
  stride: window.clips.STRIDE,
}));
const scale = TALL_IN_SHEET / plan.tall;

const jobs = Object.entries(plan.clips).flatMap(([name, clip]) => Array.from({ length: clip.count }, (_, index) => ({ name, index, sheet: clip.sheet })));
const waiting = [...jobs];
await Promise.all(pages.map(async (page) => {
  for (let job = waiting.shift(); job; job = waiting.shift()) {
    const url = await page.evaluate(([name, index]) => window.figure.drawFloppy(window.clips.CLIPS[name].frames[index]).toDataURL('image/png'), [job.name, job.index]);
    const full = sharp(Buffer.from(url.split(',')[1], 'base64'));
    const { width } = await full.metadata();
    const small = await full.resize(Math.round(width * scale), null, { kernel: 'lanczos3' }).png().toBuffer();
    const { data, info } = await sharp(small).trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 1 }).png().toBuffer({ resolveWithObject: true });
    Object.assign(job, { data, w: info.width, h: info.height, footX: plan.foot[0] * scale + info.trimOffsetLeft, footY: plan.foot[1] * scale + info.trimOffsetTop });
  }
}));
await browser.close();
server.close();

fs.mkdirSync(out, { recursive: true });
const one = (value) => Math.round(value * 10) / 10;
for (const sheet of new Set(jobs.map((job) => job.sheet))) {
  const mine = jobs.filter((job) => job.sheet === sheet).sort((a, b) => b.h - a.h);
  let [x, y, row, wide] = [GAP, GAP, 0, 0];
  for (const job of mine) {
    if (x + job.w + GAP > SHEET_WIDTH) [x, y, row] = [GAP, y + row + GAP, 0];
    Object.assign(job, { x, y });
    x += job.w + GAP;
    row = Math.max(row, job.h);
    wide = Math.max(wide, x);
  }
  const height = y + row + GAP;
  await sharp({ create: { width: wide, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(mine.map((job) => ({ input: job.data, left: job.x, top: job.y })))
    .webp({ quality: 82, alphaQuality: 90, effort: 5 })
    .toFile(path.join(out, `floppy-${sheet}.webp`));
  console.log(sheet, `${wide}x${height}`, `${Math.round(fs.statSync(path.join(out, `floppy-${sheet}.webp`)).size / 1024)} KB`, `${mine.length} pictures`);
}

const clips = Object.entries(plan.clips).map(([name, { sheet, loop, blink, after }]) => {
  const frames = jobs.filter((job) => job.name === name).sort((a, b) => a.index - b.index).map((job) => [job.x, job.y, job.w, job.h, one(job.footX), one(job.footY)]);
  return `    ${JSON.stringify(name)}: ${JSON.stringify({ sheet, loop, blink, after, frames })}`;
});
fs.writeFileSync(path.join(root, 'src/croupier/figure.json'), `{
  "note": "made by scripts/build-floppy.mjs; a picture is x, y, width, height, foot x, foot y",
  "tall": ${TALL_IN_SHEET},
  "round": ${one(plan.stride * 4 * scale)},
  "clips": {
${clips.join(',\n')}
  }
}
`);
