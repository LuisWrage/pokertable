/**
 * Sticker row on the phone: one line above the buttons that covers nothing of the game, stays open until the player closes it (also when the own turn
 * starts) and never picks a sticker by closing. A tap on a sticker sends exactly that one; press and slide sends the one
 * under the finger, and letting go off the row sends nothing. A quick double tap on the trigger never sends.
 *   node scripts/qa/sticker.mjs <WxH,...> [seats]
 */
import { launch, openPage, MockRoom, BASE, settle, shot, defaultPolicy } from './harness.mjs';

const seats = Number(process.argv[3] ?? 6);
const sizes = (process.argv[2] ?? '360x800,393x852').split(',').map((s) => s.split('x').map(Number));
const fails = [];
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) fails.push(msg);
};
const rect = (page, sel) => page.evaluate((sel) => {
  const el = document.querySelector(sel);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}, sel);
const hit = (a, b) => a && b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const browser = await launch();
for (const [w, h] of sizes) {
  const id = `${w}x${h}`;
  const room = await new MockRoom({ seats, sb: 50, bb: 100, stack: 10000 }).init();
  const page = await openPage(browser, { w, h, dpr: 2 });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForSelector('[data-qa="portrait-table"]');
  await room.fill(0);
  await room.seatHero(0);
  await room.start();
  await settle(page, 1500);
  // Opponents are still to act: open the tray while waiting.
  await page.locator('[data-qa="sticker-trigger"]').tap();
  await settle(page, 750);
  const trays = await page.evaluate(() => [...document.querySelectorAll('[data-qa="sticker-tray"]')].map((el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }));
  const cardRects = await page.evaluate(() => [...document.querySelectorAll('[data-qa="hero-cards"] .kyoto-card')].map((el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }));
  check(trays.length === 1, `${id} menu opens as one line`);
  check(cardRects.length >= 2 && !trays.some((t) => cardRects.some((c) => hit(t, c))), `${id} row lies outside the own hand`);
  check(trays.every((t) => t.x >= 0 && t.x + t.w <= w && t.y >= 0 && t.y + t.h <= h), `${id} row inside the screen`);
  // Nothing of the game lies under an open wing: opponent hands, stools (name, stack, timer), bets, pot, board, dealer puck, dock.
  const covered = await page.evaluate(() => {
    const out = [];
    const wings = [...document.querySelectorAll('[data-qa="sticker-tray"]')].map((el) => el.getBoundingClientRect());
    const sels = ['[data-qa="seat"] .kyoto-seat-body', '.m-opp-cards .kyoto-card', '.m-opp-cards img', '.kyoto-bet-amount', '.m-bet .kyoto-chip-cluster > *', '[data-qa="pot"]', '.kyoto-pot', '.kyoto-card-slot', '[data-qa="dealer-puck"]', '.m-dock > *', '[data-qa="sticker-trigger"]', '.m-hand .kyoto-hand-label', '.m-hand .kyoto-hand-detail', '[data-qa="hero-cards"] .kyoto-card', '.kyoto-seat-allin, .kyoto-allin-word'];
    for (const s of sels) for (const el of document.querySelectorAll(s)) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      for (const t of wings) if (r.left < t.right - 0.5 && t.left < r.right - 0.5 && r.top < t.bottom - 0.5 && t.top < r.bottom - 0.5) out.push(`${s} ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  });
  check(covered.length === 0, `${id} row covers nothing of the game ${covered.slice(0, 4).join(' | ')}`);
  const names = await page.evaluate(() => [document.querySelector('.kyoto-hero-anchor [data-qa="seat"]')?.getAttribute('aria-label'), document.querySelector('[data-qa="sticker-trigger"]')?.getAttribute('aria-label'), document.querySelector('[role="menu"]')?.getAttribute('aria-label')]);
  check(new Set(names).size === 3 && names.every(Boolean), `${id} own seat, button and menu have different names (${names.join(' / ')})`);
  const small = await page.evaluate(() => [...document.querySelectorAll('[data-qa="sticker-circle"]')].map((el) => el.getBoundingClientRect()).filter((r) => r.width < 43.5 || r.height < 43.5).length);
  check(small === 0, `${id} every sticker target is at least 44px (${small} smaller)`);
  await shot(page, `sticker/${id}-open`);
  const sentBefore = room.sent.filter((m) => /emoji|sticker|reaction/i.test(m.type)).length;
  // The own turn starts: the tray stays, the player closes it with a tap beside it, and that sends nothing.
  await room.runTo(0, defaultPolicy);
  await settle(page, 900);
  check(await page.locator('[data-qa="sticker-tray"]').first().isVisible(), `${id} tray stays open when the own turn starts`);
  await page.touchscreen.tap(w / 2, 20);
  await settle(page, 300);
  check(!(await page.locator('[data-qa="sticker-tray"]').first().isVisible().catch(() => false)), `${id} a tap beside the tray closes it`);
  const sentAfter = room.sent.filter((m) => /emoji|sticker|reaction/i.test(m.type)).length;
  check(sentAfter === sentBefore, `${id} closing picks no sticker (${sentAfter - sentBefore} sent)`);
  check(room.actions().length === 0, `${id} no game action from the tray`);
  await shot(page, `sticker/${id}-turn`);
  // On the own turn the tray can be opened on purpose and one tap sends one sticker.
  await page.locator('[data-qa="sticker-trigger"]').tap();
  await settle(page, 750);
  // On its way and at the table it is one sticker: never two copies apart, never a gap.
  await page.evaluate(() => {
    window.__way = [];
    const pic = document.querySelectorAll('[data-qa="sticker-circle"]')[2].querySelector('img').src;
    const seen = (el) => { let o = 1; for (let n = el; n; n = n.parentElement) o *= Number(getComputedStyle(n).opacity); return o; };
    const t0 = performance.now();
    const frame = () => {
      const all = [...document.querySelectorAll('[data-qa="sticker-circle"] img, [data-qa="sticker-bubble"] img')].filter((el) => el.src === pic && seen(el) > 0.04)
        .map((el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, o: seen(el) }; });
      window.__way.push({ n: all.length, apart: all.length > 1 ? Math.hypot(all[0].x - all[1].x, all[0].y - all[1].y) + Math.abs(all[0].w - all[1].w) : 0, o: Math.max(0, ...all.map((v) => v.o)) });
      if (performance.now() - t0 < 1400) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  await page.locator('[data-qa="sticker-circle"]').nth(2).tap();
  await settle(page, 500);
  await page.waitForFunction(() => window.__way.length > 0);
  const way = await page.evaluate(() => ({ frames: window.__way.length, apart: Math.max(...window.__way.map((f) => f.apart)), dim: Math.min(...window.__way.map((f) => f.o)) }));
  check(way.apart < 4 && way.dim > 0.9, `${id} the sent sticker is one sticker all the way (${way.frames} frames, copies ${way.apart.toFixed(1)}px apart, dimmest ${way.dim.toFixed(2)})`);
  // The sent sticker shows beside the own cards: not on the own name, stack or timer, not on a card.
  const bubble = await page.evaluate(() => {
    const b = document.querySelector('[data-qa="sticker-bubble"]')?.getBoundingClientRect();
    if (!b) return null;
    const hits = [];
    for (const s of ['[data-qa="seat"] .kyoto-seat-body', '[data-qa="hero-cards"] .kyoto-card', '.m-hand .kyoto-hand-label', '.m-hand .kyoto-hand-detail', '.kyoto-bet-amount', '.m-opp-cards img', '.m-opp-cards .kyoto-card']) for (const el of document.querySelectorAll(s)) {
      const r = el.getBoundingClientRect();
      if (r.width && r.left < b.right - 1 && b.left < r.right - 1 && r.top < b.bottom - 1 && b.top < r.bottom - 1) hits.push(s);
    }
    return { hits, x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width) };
  });
  check(!!bubble && bubble.hits.length === 0, `${id} own sticker shows clear of name, hand and bets ${JSON.stringify(bubble)}`);
  await shot(page, `sticker/${id}-sent`);
  const types = room.sent.map((m) => m.type).filter((t) => /emoji|sticker|reaction/i.test(t));
  check(types.length - sentBefore === 1, `${id} one tap sends one sticker (${types.join(',')})`);
  check(room.actions().length === 0, `${id} the sticker tap is no game action`);
  // Press and slide: the finger goes down on the trigger, slides onto the fourth sticker and lets go there.
  const count = () => room.sent.filter((m) => m.type === 'emoji:send');
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const slide = async (nth) => {
    await settle(page, 1700); // send cooldown
    await room.advance(3000);
    const t = await rect(page, '[data-qa="sticker-trigger"]');
    const from = { x: t.x + t.w / 2, y: t.y + t.h / 2 };
    await touch('touchStart', from.x, from.y);
    await page.waitForTimeout(900); // the stickers have come to rest
    const s = nth === null ? { x: w / 2, y: h * 0.4 } : await page.evaluate((n) => { const r = document.querySelectorAll('[data-qa="sticker-circle"]')[n].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, nth);
    for (let i = 1; i <= 8; i++) await touch('touchMove', from.x + ((s.x - from.x) * i) / 8, from.y + ((s.y - from.y) * i) / 8);
    await page.waitForTimeout(150);
    if (nth !== null) await shot(page, `sticker/${id}-slide`);
    await touch('touchEnd');
    await settle(page, 400);
  };
  const gone = await page.waitForFunction(() => !document.querySelector('[data-qa="sticker-circle"]'), null, { timeout: 500 }).then(() => true, () => false);
  check(gone, `${id} the row is gone after sending`);
  let n0 = count().length;
  await slide(3);
  check(count().length === n0 + 1 && count().at(-1).emojiId === 'cool', `${id} press and slide sends the sticker under the finger (${count().at(-1)?.emojiId})`);
  n0 = count().length;
  await slide(null);
  check(count().length === n0, `${id} letting go off the row sends nothing`);
  await page.touchscreen.tap(w / 2, 20);
  await settle(page, 400);
  const tr = await rect(page, '[data-qa="sticker-trigger"]');
  await page.touchscreen.tap(tr.x + tr.w / 2, tr.y + tr.h / 2);
  await page.touchscreen.tap(tr.x + tr.w / 2, tr.y + tr.h / 2);
  await settle(page, 400);
  check(count().length === n0, `${id} a double tap on the trigger sends nothing`);
  await page.touchscreen.tap(w / 2, 20);
  await settle(page, 400);
  // The same on a busy phone: the row appears late, and the second tap lands on it.
  await page.evaluate(() => {
    new MutationObserver((_, seen) => {
      if (!document.querySelector('[data-qa="sticker-tray"]')) return;
      seen.disconnect();
      for (const end = performance.now() + 300; performance.now() < end;);
    }).observe(document.body, { childList: true, subtree: true });
  });
  await page.touchscreen.tap(tr.x + tr.w / 2, tr.y + tr.h / 2);
  await page.touchscreen.tap(tr.x + tr.w / 2, tr.y + tr.h / 2);
  await settle(page, 400);
  check(count().length === n0, `${id} a double tap on a busy phone sends nothing`);
  await page.touchscreen.tap(w / 2, 20);
  await settle(page, 400);
  check(room.actions().length === 0, `${id} no gesture on the stickers is a game action`);
  // Every opponent's sticker stands whole on the screen, centred over its own stool and clear of the name and the cards.
  for (const s of room.state().seats) if (s && s.seatIndex !== 0) await room.npcSay(s.seatIndex, 'cool');
  await settle(page, 1000);
  const others = await page.evaluate(() => {
    const box = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, x: (r.left + r.right) / 2 }; };
    const over = (a, b) => a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1;
    const stools = [...document.querySelectorAll('[data-qa="seat"] .kyoto-seat-body')].map(box);
    const texts = [...document.querySelectorAll('.m-hud .kyoto-turn-text, [data-qa="seat"] .kyoto-player-name, [data-qa="seat"] .kyoto-player-stack, .m-opp-cards img, [data-qa="hero-cards"] .kyoto-card')].map(box);
    return [...document.querySelectorAll('[data-qa="sticker-bubble"]')].map(box).map((b) => ({
      cut: b.l < 0 || b.r > window.innerWidth || b.t < 0,
      off: Math.min(...stools.filter((s) => s.t > b.t - 4).map((s) => Math.abs(s.x - b.x))),
      covers: texts.some((t) => over(b, t)),
      at: `${Math.round(b.l)},${Math.round(b.t)}`,
    }));
  });
  check(others.length >= seats - 1, `${id} every opponent's sticker shows (${others.length})`);
  check(others.every((o) => !o.cut), `${id} no sticker is cut off by the screen (${others.filter((o) => o.cut).map((o) => o.at).join(' ') || 'none'})`);
  check(others.filter((o) => o.off < 2).length >= seats - 1, `${id} stickers stand centred over their stools`);
  check(others.every((o) => !o.covers), `${id} no sticker covers the status line, a name, a stack or a card (${others.filter((o) => o.covers).map((o) => o.at).join(' ') || 'none'})`);
  await shot(page, `sticker/${id}-others`);
  check(page.errors.length === 0, `${id} no page errors ${page.errors.slice(0, 2)}`);
  await page.context().close();
}
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall sticker checks passed');
process.exit(fails.length ? 1 : 0);
