/**
 * One card back everywhere, per mode: loaded file, ratio, motif. Crops of equal size side by side.
 * Competitive is simulated locally (the harness room is patched to a ranked table; no account, no live rank).
 *   node scripts/qa/cardbacks.mjs [WxH] [tag]
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { launch, heroTurnScene, settle, OUT, raiseThenFold } from './harness.mjs';

const require = createRequire(import.meta.url);
const sharp = require('sharp');
const [w, h] = (process.argv[2] ?? '393x852').split('x').map(Number);
const tag = process.argv[3] ?? 'cardbacks';
const dir = path.join(OUT, tag);
fs.mkdirSync(dir, { recursive: true });
const EXPECT = { casual: '/assets/cards/card-back.svg', competitive: '/assets/cards/card-back-competitive.svg' };
const fails = [];
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };
const browser = await launch();
const CW = 140, CH = 196;

for (const mode of ['casual', 'competitive']) {
  const patch = mode === 'competitive' ? (s) => { s.config.mode = 'competitive'; s.config.competitiveTierId = 'basalt'; return s; } : null;
  const { room, page } = await heroTurnScene(browser, { w, h, seats: 6, dpr: 3, room: { patch }, policy: raiseThenFold(25) });
  const crops = [];
  const station = async (name, scope) => {
    const info = await page.evaluate((scope) => {
      const out = [];
      for (const img of document.querySelectorAll('img')) {
        const p = new URL(img.src, location.href).pathname;
        const isBack = img.classList.contains('kyoto-card-back') || img.classList.contains('is-back') || img.classList.contains('lc-card-back') || /card-back/.test(p);
        if (!isBack) continue;
        if (scope && !img.closest(scope)) continue;
        const r = img.getBoundingClientRect();
        if (r.width < 3 || r.height < 3) continue;
        let op = 1; for (let e = img; e && e.nodeType === 1; e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
        if (op < 0.2) continue;
        out.push({ p, loaded: img.complete && img.naturalWidth > 0, nat: img.naturalWidth / img.naturalHeight, box: img.offsetWidth / img.offsetHeight, x: r.left, y: r.top, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight });
      }
      return out;
    }, scope ?? null);
    check(info.length > 0, `${mode} ${name}: a card back is on screen (${info.length})`);
    const wrong = info.filter((i) => i.p !== EXPECT[mode]);
    check(wrong.length === 0, `${mode} ${name}: every back loads ${EXPECT[mode]} ${[...new Set(wrong.map((i) => i.p))].join(' ')}`);
    check(info.every((i) => i.loaded), `${mode} ${name}: file decoded`);
    const ratioOff = info.filter((i) => Math.abs(i.nat - CW / CH) > 0.01 || Math.abs(i.box - CW / CH) > 0.02);
    check(ratioOff.length === 0, `${mode} ${name}: ratio 140:196 (file and box) ${ratioOff.map((i) => `${i.nat.toFixed(3)}/${i.box.toFixed(3)}`).join(' ')}`);
    const i = info.find((i) => i.x >= 0 && i.y >= 0 && i.x + i.w <= i.vw && i.y + i.h <= i.vh) ?? info[0];
    if (i) {
      const buf = await page.screenshot({ clip: { x: Math.max(0, i.x - 2), y: Math.max(0, i.y - 2), width: i.w + 4, height: i.h + 4 } });
      crops.push({ name, buf: await sharp(buf).resize(CW * 2, CH * 2, { fit: 'contain', background: '#22262c' }).png().toBuffer() });
    }
  };
  await station('1 Gegnerkarte', '.kyoto-stage:not([data-bare])');
  const fold = page.locator('[data-action="fold"]').first();
  if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) await fold.tap(); else await fold.click();
  await page.waitForTimeout(230);
  await station('2 eigene Karten im Flip', '.m-hero-throw, .kyoto-fold-throw, .kyoto-muck, [data-qa="hero-cards"]');
  await settle(page, 1200);
  await station('3 gelandeter Fold', '.kyoto-muck');
  const muck = page.locator('[data-qa="hero-muck"]').first();
  const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  if (touch) await muck.tap(); else await muck.hover();
  await settle(page, 700);
  if (touch) await page.touchscreen.tap(8, h / 2); else await page.mouse.move(5, 5);
  await settle(page, 900);
  await station('4 zurück aus dem Peek', '.kyoto-muck');
  // The hand ends without a showdown: the winner's cards stay face down in the ledger.
  await room.runTo(0, (st, seat) => (st.currentHighBet > seat.currentBet ? ['fold'] : ['check'])).catch((e) => console.log('runTo', String(e)));
  console.log('   hand over:', room.state().street, !!room.state().lastHandLog);
  await settle(page, 800);
  const opener = page.locator('[data-qa="menu"], [data-hud="ledger"]').first();
  if (touch) await opener.tap(); else await opener.click();
  await settle(page, 900);
  await page.locator('[data-qa="ledger-last-hand"]').scrollIntoViewIfNeeded();
  await station('5 verdeckte Ledger-Karten', '[data-qa="ledger-last-hand"]');
  let x = 0;
  const comp = crops.map((c) => { const o = { input: c.buf, left: x, top: 0 }; x += CW * 2 + 8; return o; });
  if (comp.length) await sharp({ create: { width: x, height: CH * 2, channels: 3, background: '#22262c' } }).composite(comp).png().toFile(path.join(dir, `${mode}-${w}x${h}.png`));
  console.log(`   crops ${mode}: ${crops.map((c) => c.name).join(' | ')}`);
  await page.context().close();
}
// The file itself and the inlined fallback, same size.
{
  const page = await (await browser.newContext({ viewport: { width: 700, height: 420 }, deviceScaleFactor: 2 })).newPage();
  await page.goto(`${process.env.QA_BASE ?? 'http://localhost:5173'}/`);
  await page.evaluate(() => {
    document.body.innerHTML = '<div style="display:flex;gap:16px;padding:16px;background:#22262c;width:668px;height:388px">' +
      '<img src="/assets/cards/card-back.svg" style="width:140px;height:196px">' +
      '<img src="/assets/cards/card-back-competitive.svg" style="width:140px;height:196px">' +
      '<img class="kyoto-card-back" src="/assets/cards/missing.svg" alt="" style="width:140px;height:196px;border-radius:8px">' + '</div>';
  });
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(dir, 'files-and-fallback.png'), clip: { x: 0, y: 0, width: 500, height: 228 } });
}
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall card back checks passed');
process.exit(fails.length ? 1 : 0);
