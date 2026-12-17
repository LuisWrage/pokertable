/**
 * Open sticker wings against everything around them, on the real page: stools (round, with air), opponent hands,
 * bets, pot, board, dealer puck, own cards, own hand strength (one and two lines), own action callout, sticker
 * button, status line and dock. Also right after an own action, while its callout still shows.
 *   node scripts/qa/sticker-air.mjs <WxH,...> [seats,...] [tag]
 */
import { launch, openPage, MockRoom, BASE, settle, shot, heroDeck, defaultPolicy } from './harness.mjs';

const sizes = (process.argv[2] ?? '375x667').split(',').map((s) => s.split('x').map(Number));
const seatCounts = (process.argv[3] ?? '9').split(',').map(Number);
const tag = process.argv[4] ?? 'sticker-air';
const STOOL_AIR = 6;
const fails = [];
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };

const measure = (page, air) => page.evaluate((air) => {
  const out = [];
  const wings = [...document.querySelectorAll('[data-qa="sticker-tray"]')].map((el) => el.getBoundingClientRect());
  if (wings.length !== 2) return { out: [`${wings.length} wings`], minStool: null, wings: [] };
  let minStool = Infinity;
  for (const el of document.querySelectorAll('[data-qa="seat"] .kyoto-seat-body')) {
    const r = el.getBoundingClientRect();
    if (!r.width) continue;
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2, rad = r.width / 2;
    for (const t of wings) {
      const nx = Math.min(Math.max(cx, t.left), t.right), ny = Math.min(Math.max(cy, t.top), t.bottom);
      const d = Math.hypot(cx - nx, cy - ny) - rad;
      minStool = Math.min(minStool, d);
      if (d < air) out.push(`stool ${el.closest('[data-qa="seat"]')?.textContent?.trim().slice(0, 8)} ${d.toFixed(1)}px from a wing`);
    }
  }
  const rectSels = ['.m-opp-cards img', '.kyoto-bet-amount', '.m-bet .kyoto-chip-cluster > *', '[data-qa="pot"]', '.kyoto-board-slot', '[data-qa="dealer-puck"]', '[data-qa="hero-cards"] .kyoto-card', '.m-hand .kyoto-hand-label', '.m-hand .kyoto-hand-detail', '[data-qa="seat-callout"]', '[data-qa="sticker-trigger"]', '.m-hud', '.m-dock > *', '[data-qa="hero-muck"]', '.kyoto-muck-card'];
  for (const s of rectSels) for (const el of document.querySelectorAll(s)) {
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) < 0.05) continue;
    const range = document.createRange(); range.selectNodeContents(el);
    const rects = el.children.length === 0 && el.textContent.trim() ? [...range.getClientRects()] : [el.getBoundingClientRect()];
    for (const r of rects) {
      if (!r.width || !r.height) continue;
      for (const t of wings) if (r.left < t.right - 0.5 && t.left < r.right - 0.5 && r.top < t.bottom - 0.5 && t.top < r.bottom - 0.5) out.push(`${s} "${(el.textContent || '').trim().slice(0, 14)}" ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
  }
  if (wings[0].right > wings[1].left) out.push('wings overlap each other');
  for (const t of wings) if (t.left < 2 || t.right > innerWidth - 2) out.push(`wing ${Math.round(t.left)}..${Math.round(t.right)} at the screen edge`);
  // Every sticker target is reachable at its centre.
  for (const b of document.querySelectorAll('[data-qa="sticker-tray"] button')) {
    const r = b.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!(top === b || b.contains(top))) out.push('a sticker is covered');
    if (r.width < 43.5 || r.height < 43.5) out.push(`sticker target ${Math.round(r.width)}x${Math.round(r.height)}`);
  }
  return { out: [...new Set(out)], minStool: Number(minStool.toFixed(1)), wings: wings.map((t) => [Math.round(t.left), Math.round(t.top), Math.round(t.right), Math.round(t.bottom)]) };
}, air);

const browser = await launch();
for (const seats of seatCounts) for (const [w, h] of sizes) {
  for (const [name, hero] of [['one-line', ['7D', '7S']], ['two-line', ['KD', '8S']]]) {
    const id = `${seats}max-${w}x${h}-${name}`;
    const room = await new MockRoom({ seats, sb: 50, bb: 100, stack: 10000, decks: [heroDeck(seats, hero)] }).init();
    const page = await openPage(browser, { w, h, dpr: 2 });
    await room.attach(page);
    await page.goto(`${BASE}/room/CLUB-QA234`);
    await page.waitForSelector('[data-qa="portrait-table"]');
    await room.fill(0);
    await room.seatHero(0);
    await room.start();
    await settle(page, 1500);
    const trigger = page.locator('[data-qa="sticker-trigger"]');
    // 1. Waiting for the others.
    if (room.state().activeSeatIndex !== 0) {
      await trigger.tap();
      await settle(page, 400);
      const m = await measure(page, STOOL_AIR);
      await shot(page, `${tag}/${id}-waiting`);
      check(m.out.length === 0, `${id} waiting: wings free, nearest stool ${m.minStool}px, wings ${JSON.stringify(m.wings)} ${m.out.slice(0, 4).join(' | ')}`);
      await page.keyboard.press('Escape');
      await settle(page, 250);
    }
    // 2. Right after the own action, with its callout still up.
    await room.runTo(0, defaultPolicy);
    await settle(page, 900);
    const act = page.locator('[data-action="call"], [data-action="check"]').first();
    await act.tap();
    await page.waitForTimeout(160);
    await trigger.tap();
    await page.waitForTimeout(260);
    const m2 = await measure(page, STOOL_AIR);
    const lines = await page.evaluate(() => { const el = document.querySelector('.m-hand'); return el ? Math.round(el.getBoundingClientRect().height) : 0; });
    await shot(page, `${tag}/${id}-after-action`);
    check(m2.out.length === 0, `${id} after own action (hand block ${lines}px): wings free, nearest stool ${m2.minStool}px ${m2.out.slice(0, 4).join(' | ')}`);
    check(page.errors.length === 0, `${id} no page errors ${page.errors.slice(0, 2)}`);
    await page.context().close();
  }
}
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall sticker air checks passed');
process.exit(fails.length ? 1 : 0);
