/**
 * Type sizes and contrast at the table: every visible text of the stage with its computed size, its colour and the
 * contrast against the picture behind it (text hidden for the sample). Chips and BB display.
 * The text on a stool follows the size of the stool (seat-names.mjs), so only its contrast is judged here.
 *   node scripts/qa/type-sizes.mjs <WxH,...> [seats] [minPx]
 */
import { createRequire } from 'node:module';
import { launch, heroTurnScene, settle, shot } from './harness.mjs';
import { readColour } from './contrast.mjs';

const require = createRequire(import.meta.url);
const sharp = require('sharp');
const sizes = (process.argv[2] ?? '844x390').split(',').map((s) => s.split('x').map(Number));
const seats = Number(process.argv[3] ?? 6);
const minPx = Number(process.argv[4] ?? 9);
const fails = [];
const lum = (r, g, b) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };

async function collect(page) {
  return page.evaluate(() => {
    const out = [];
    const root = document.querySelector('.kyoto-stage');
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const seen = new Set();
    while (walker.nextNode()) {
      const n = walker.currentNode;
      if (!n.textContent.trim()) continue;
      const el = n.parentElement;
      if (seen.has(el)) continue;
      seen.add(el);
      const cs = getComputedStyle(el);
      const range = document.createRange();
      range.selectNodeContents(n);
      const r = range.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || cs.visibility === 'hidden') continue;
      // The letters themselves, without the air of the line above capitals and below the baseline.
      const px = parseFloat(cs.fontSize);
      let op = 1;
      for (let e = el; e && e !== document.body; e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
      if (op < 0.2) continue;
      if (el.closest('.kyoto-sr-only')) continue;
      if (el.closest('[aria-hidden="true"]') && !el.closest('.kyoto-seat-body, .kyoto-bet-amount')) continue;
      out.push({ cls: (el.className.toString().split(' ')[0] || el.tagName), text: n.textContent.trim().slice(0, 18), px, onStool: !!el.closest('.kyoto-stool-text'), color: cs.color, op, box: { x: r.left, y: (r.top + r.bottom) / 2 - px * 0.38, w: r.width, h: px * 0.76 } });
    }
    return out;
  });
}
async function contrast(page, list) {
  const tag = await page.addStyleTag({ content: '.kyoto-stage, .kyoto-stage * { color: transparent !important; text-shadow: none !important; -webkit-text-fill-color: transparent !important; }' });
  const png = await page.screenshot();
  await tag.evaluate((el) => el.remove());
  const meta = await sharp(png).metadata();
  const dpr = await page.evaluate(() => devicePixelRatio);
  for (const t of list) {
    const region = { left: Math.max(0, Math.floor(t.box.x * dpr)), top: Math.max(0, Math.floor(t.box.y * dpr)), width: Math.max(1, Math.ceil(t.box.w * dpr)), height: Math.max(1, Math.ceil(t.box.h * dpr)) };
    region.width = Math.min(region.width, meta.width - region.left); region.height = Math.min(region.height, meta.height - region.top);
    if (region.width < 1 || region.height < 1) { t.ratio = null; continue; }
    const { data } = await sharp(png).extract(region).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    // Worst case: the lightest tenth of the ground for light text, the darkest for dark text.
    const ls = [];
    for (let i = 0; i < data.length; i += 3) ls.push(lum(data[i], data[i + 1], data[i + 2]));
    ls.sort((a, b) => a - b);
    const [red, green, blue, opacity] = readColour(t.color);
    const a = opacity * t.op;
    const mean = ls.reduce((s, v) => s + v, 0) / ls.length;
    const fgRaw = lum(red, green, blue);
    const bg = fgRaw > mean ? ls[Math.floor(ls.length * 0.9)] : ls[Math.floor(ls.length * 0.1)];
    const fg = fgRaw * a + bg * (1 - a);
    t.ratio = Math.round(((Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05)) * 10) / 10;
  }
}
const browser = await launch();
for (const [w, h] of sizes) {
  for (const bbMode of [false, true]) {
    const id = `${seats}max-${w}x${h}-${bbMode ? 'bb' : 'chips'}`;
    const { page } = await heroTurnScene(browser, { w, h, seats, dpr: 2, room: { sb: 50, bb: 100, stack: 123450 } });
    if (bbMode) {
      const t = page.locator('[data-qa="bb-toggle"]').first();
      if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) await t.tap().catch(() => {}); else await t.click().catch(() => {});
      await settle(page, 300);
    }
    const list = await collect(page);
    await contrast(page, list);
    await shot(page, `type/${id}`);
    const byCls = new Map();
    for (const t of list) { const k = t.onStool ? `${t.cls} (stool)` : t.cls; const e = byCls.get(k) ?? { onStool: t.onStool, px: t.px, ratio: t.ratio ?? 99, text: t.text, n: 0 }; e.px = Math.min(e.px, t.px); if (t.ratio != null && t.ratio <= e.ratio) { e.ratio = t.ratio; e.text = t.text; } e.n++; byCls.set(k, e); }
    console.log(`\n${id}`);
    for (const [k, e] of [...byCls].sort((a, b) => a[1].px - b[1].px)) {
      const small = !e.onStool && e.px < minPx, low = e.ratio < 4.5;
      console.log(`${small || low ? 'FAIL' : 'ok  '} ${k.padEnd(28)} ${e.px.toFixed(1)}px  contrast ${e.ratio}  x${e.n}  "${e.text}"`);
      if (small || low) fails.push(`${id} ${k} ${e.px}px ${e.ratio}`);
    }
    await page.context().close();
  }
}
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall type checks passed');
process.exit(fails.length ? 1 : 0);
