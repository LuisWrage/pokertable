/**
 * Text areas at the table: action callouts ("Call", "Fold", "Raise", "Check"), the hand strength and the names never
 * lie on a card, on another seat or on a bet, and on the light wood rail only with a plate of their own. Callouts live
 * about a second, so every one is frozen in the middle of its hold before it is measured and photographed.
 *   node scripts/qa/text-zones.mjs <WxH,...> [seats] [tag] [fine]
 * `fine` forces a mouse pointer (e.g. 768x1024 with a fine pointer).
 */
import { createRequire } from 'node:module';
import { launch, openPage, MockRoom, BASE, raiseThenFold, defaultPolicy, settle, shot } from './harness.mjs';

const require = createRequire(import.meta.url);
const sharp = require('sharp');
const sizes = (process.argv[2] ?? '956x440').split(',').map((s) => s.split('x').map(Number));
const seats = Number(process.argv[3] ?? 6);
const tag = process.argv[4] ?? 'text';
const fine = process.argv[5] === 'fine';
const fails = [];
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) fails.push(msg);
};

/** Page side: measure one text element against cards, bets, seats and other texts. */
const PAGE_LIB = () => {
  const box = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
  const hit = (a, b) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
  const circ = (t, s) => { const cx = s.x + s.w / 2, cy = s.y + s.h / 2; const nx = Math.min(Math.max(cx, t.x), t.x + t.w), ny = Math.min(Math.max(cy, t.y), t.y + t.h); return Math.hypot(cx - nx, cy - ny) < s.w / 2 - 0.5; };
  const shown = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 1 && r.height > 1 && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05; };
  const glyphs = (el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const rr = [...range.getClientRects()].filter((r) => r.width > 0);
    if (!rr.length) return box(el);
    const x0 = Math.min(...rr.map((r) => r.left)), y0 = Math.min(...rr.map((r) => r.top)), x1 = Math.max(...rr.map((r) => r.right)), y1 = Math.max(...rr.map((r) => r.bottom));
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  };
  window.__textZone = (el, kind) => {
    const b = glyphs(el);
    const cards = [...document.querySelectorAll('.kyoto-stage .kyoto-card, .kyoto-stage .kyoto-card-back')].filter(shown).map(box);
    const seatsB = [...document.querySelectorAll('[data-qa="seat"] .kyoto-seat-body')].filter(shown).map(box);
    const bets = [...document.querySelectorAll('.kyoto-bet-amount, [data-qa="pot"], .kyoto-pot-amount')].filter(shown).map(box);
    const others = [...document.querySelectorAll('[data-qa="seat-callout"], .kyoto-hand-plate')].filter((o) => o !== el && shown(o));
    const touches = [];
    if (cards.some((c) => hit(b, c))) touches.push('card');
    if (bets.some((c) => hit(b, c))) touches.push('bet');
    if (seatsB.some((s) => circ(b, s))) touches.push('seat');
    for (const o of others) if (hit(b, glyphs(o))) touches.push(`text "${o.textContent}"`);
    if (b.x < 0 || b.y < 0 || b.x + b.w > innerWidth || b.y + b.h > innerHeight) touches.push('viewport edge');
    // A plate of its own carries the text over whatever lies below it.
    const plate = !/^rgba|\/|transparent/.test(getComputedStyle(el).backgroundColor);
    return { kind, text: el.textContent, box: b, touches, plate, size: parseFloat(getComputedStyle(el).fontSize) };
  };
  window.__seen = [];
  const freeze = (el) => {
    for (const a of el.getAnimations()) {
      a.pause();
      const t = a.effect.getComputedTiming();
      a.currentTime = (t.delay || 0) + (t.duration || 1000) * 0.5;
    }
    window.__seen.push(window.__textZone(el, 'callout'));
  };
  new MutationObserver((ms) => {
    for (const m of ms) for (const n of m.addedNodes) {
      if (!(n instanceof Element)) continue;
      const list = n.matches('[data-qa="seat-callout"]') ? [n] : [...n.querySelectorAll('[data-qa="seat-callout"]')];
      // One frame later: the animation exists and the layout is final.
      for (const el of list) requestAnimationFrame(() => el.isConnected && freeze(el));
    }
  }).observe(document, { childList: true, subtree: true });
};
async function zones(page) {
  return page.evaluate(() => {
    const seen = window.__seen.splice(0);
    const hand = [...document.querySelectorAll('.kyoto-hand-plate')].filter((el) => el.getBoundingClientRect().width > 1 && getComputedStyle(el).visibility !== 'hidden').map((el) => window.__textZone(el, 'hand'));
    return [...seen, ...hand];
  });
}
/** Mean luminance of the picture behind each text (texts hidden): the light wood rail reads far above the floor and the felt. */
async function ground(page, list) {
  await page.addStyleTag({ content: '[data-qa="seat-callout"], .kyoto-hand-plate { visibility: hidden !important; }' }).then((h) => (page._hide = h));
  const png = await page.screenshot();
  await page._hide.evaluate((el) => el.remove());
  const dpr = await page.evaluate(() => devicePixelRatio);
  for (const t of list) {
    const left = Math.max(0, Math.round(t.box.x * dpr)), top = Math.max(0, Math.round(t.box.y * dpr));
    const width = Math.max(1, Math.round(t.box.w * dpr)), height = Math.max(1, Math.round(t.box.h * dpr));
    const meta = await sharp(png).metadata();
    const region = { left: Math.min(left, meta.width - 2), top: Math.min(top, meta.height - 2), width: Math.min(width, meta.width - left - 1), height: Math.min(height, meta.height - top - 1) };
    if (region.width < 1 || region.height < 1) { t.luma = 0; t.lightShare = 0; continue; }
    const { data } = await sharp(png).extract(region).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    let sum = 0, light = 0;
    for (let i = 0; i < data.length; i += 3) { const l = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]; sum += l; if (l > 120) light++; }
    t.luma = Math.round(sum / (data.length / 3));
    t.lightShare = Math.round((light / (data.length / 3)) * 100);
  }
}
async function station(page, id, name) {
  await page.waitForTimeout(260);
  await shot(page, `${tag}/${id}-${name}`);
  const list = await zones(page);
  await ground(page, list);
  for (const t of list) {
    const where = `${Math.round(t.box.x)},${Math.round(t.box.y)} ${Math.round(t.box.w)}x${Math.round(t.box.h)}`;
    check(t.touches.length === 0, `${id} ${name} ${t.kind} "${t.text}" touches nothing (${where}) ${t.touches.join(', ')}`);
    check(t.plate || t.lightShare <= 12, `${id} ${name} ${t.kind} "${t.text}" lies on ${t.plate ? 'a plate of its own' : 'a dark ground'} (${where}; light wood under ${t.lightShare} % of the text, mean ${t.luma})`);
  }
  return list;
}

const browser = await launch();
for (const [w, h] of sizes) {
  const id = `${seats}max-${w}x${h}${fine ? '-fine' : ''}`;
  const room = await new MockRoom({ seats }).init();
  const page = await openPage(browser, { w, h, dpr: 1, ...(fine ? { touch: false } : {}) });
  await page.addInitScript(PAGE_LIB);
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForFunction(() => !!document.querySelector('[data-qa="seat"], [data-qa="portrait-table"], .kyoto-stage'), null, { timeout: 15000 });
  await room.fill(0);
  await room.seatHero(0);
  await room.start();
  await settle(page, 1500);
  await page.evaluate(() => window.__seen.splice(0));
  await room.runTo(0, seats === 2 ? defaultPolicy : raiseThenFold(25));
  const layout = await page.evaluate(() => (document.querySelector('.kyoto-stage.is-portrait') ? 'portrait' : [...(document.querySelector('.hud-room')?.classList ?? [])].filter((c) => c.startsWith('is-')).join(' ')));
  console.log(`${id} layout: ${layout || 'desktop'}`);
  const a = await station(page, id, '1-opponents-acted');
  check(a.some((t) => t.kind === 'callout'), `${id} opponent callouts were measured (${a.filter((t) => t.kind === 'callout').map((t) => t.text).join(',')})`);
  await settle(page, 1400);
  const btn = page.locator('[data-action="call"], [data-action="check"]').first();
  if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) await btn.tap(); else await btn.click();
  const b = await station(page, id, '2-own-action');
  check(b.some((t) => t.kind === 'callout' && /Call|Check/.test(t.text)), `${id} own callout was measured`);
  check(b.some((t) => t.kind === 'hand'), `${id} hand strength was measured`);
  check(page.errors.length === 0, `${id} no page errors ${page.errors.slice(0, 2)}`);
  await page.context().close();
}
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall text zone checks passed');
process.exit(fails.length ? 1 : 0);
