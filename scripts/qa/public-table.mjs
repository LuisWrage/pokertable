/**
 * Public casual tables: watch, sit down, bust and buy in again, own turn with the sticker menu open, next table.
 * The table is the real party/pokerTable.ts; only the "busted" and "BOT" stations patch the state the page receives.
 *   node scripts/qa/public-table.mjs [WxH,...]
 */
import { BASE, MockRoom, heroTurnScene, launch, openPage, settle, shot } from './harness.mjs';

const DEFAULT = '375x667,667x375,393x852,852x393,402x874,874x402,440x956,956x440,1440x900';
const sizes = (process.argv[2] ?? DEFAULT).split(',');
const fails = [];
const check = (ok, id, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${id} ${msg}`);
  if (!ok) fails.push(`${id} ${msg}`);
};
const inView = (b, w, h) => !!b && b.x >= 0 && b.y >= 0 && b.x + b.width <= w + 1 && b.y + b.height <= h + 1;
const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const stickersOpen = (p) => p.evaluate(() => [...document.querySelectorAll('[data-qa="sticker-circle"]')].some((b) => {
  const menu = b.closest('.kyoto-sticker-menu');
  if (menu && !menu.classList.contains('is-open')) return false;
  const r = b.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}));

const browser = await launch();
try {
  for (const id of sizes) {
    const [w, h] = id.split('x').map(Number);
    const dpr = w <= 1024 && h <= 1024 ? 3 : 1;
    const code = 'CASUAL-QA2B0001';

    // 1-4: public room, real table, real cold start.
    const room = await new MockRoom({ roomCode: code, frozen: false, timings: { botThinkMs: 2500, autoStartDelayMs: 900 } }).init();
    const page = await openPage(browser, { w, h, dpr });
    const qa = (k) => page.locator(`[data-qa="${k}"]`);
    try {
      await room.attach(page);
      await page.addInitScript(() => localStorage.setItem('pokerclub:name', 'Pia'));
      await page.route('**/api/match/watch', (route) => route.fulfill({ json: { roomCode: code } }));
      await page.goto(`${BASE}/`);
      await settle(page, 900);
      await qa('casual-public').waitFor();
      check(inView(await qa('casual-public').boundingBox(), w, h), id, 'lobby: public button in view');
      await shot(page, `public-table/${id}-1-lobby`);
      await qa('casual-public').click();
      await qa('watch-controls').waitFor();
      await settle(page, 900);
      for (const k of ['casual-play', 'next-table']) {
        const b = await qa(k).boundingBox();
        check(inView(b, w, h) && b.height >= 44, id, `watch: ${k} in view, ${b ? Math.round(b.height) : 0}px high`);
      }
      const seatRects = await page.locator('.kyoto-seat').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
      const ctl = await qa('watch-controls').boundingBox();
      check(!seatRects.some((r) => overlaps(r, ctl)), id, 'watch: controls clear of every seat');
      await shot(page, `public-table/${id}-2-watch`);

      // Classic BOT marker on a patched seat: label inside the stool, name still readable.
      room.patch = (s) => {
        const i = s.seats.findIndex((x) => x && x.name !== 'Pia');
        if (i >= 0) s.seats[i] = { ...s.seats[i], isExplicitBot: true };
        return s;
      };
      room.resend?.();
      await page.waitForTimeout(150);
      await qa('casual-play').click();
      await page.locator('.kyoto-seat.is-hero').first().waitFor({ timeout: 8000 });
      await settle(page, 900);
      const marker = page.locator('[data-qa="classic-bot"]').first();
      if (await marker.count()) {
        const r = await marker.evaluate((el) => {
          const name = el.parentElement.querySelector('.kyoto-player-name').getBoundingClientRect();
          const m = el.getBoundingClientRect();
          return { m: m.toJSON(), name: name.toJSON() };
        });
        check(r.m.y + r.m.height <= r.name.y + 2, id, `BOT marker above the name (marker bottom ${Math.round(r.m.y + r.m.height)}, name top ${Math.round(r.name.y)})`);
      } else check(false, id, 'BOT marker rendered');
      check(room.sent.filter((m) => m.type === 'seat:join').length === 1, id, 'Mitspielen sends exactly one join');
      await shot(page, `public-table/${id}-3-seated`);

      // Busted between hands: rebuy controls visible, in the thumb zone, nothing covers them.
      room.patch = (s) => {
        for (const [i, x] of s.seats.entries()) {
          if (x?.name === 'Pia') s.seats[i] = { ...x, stack: 0, hasCards: false, holeCards: null, status: 'sitting_out' };
          else if (x) s.seats[i] = { ...x, isExplicitBot: i === 1 };
        }
        return s;
      };
      room.resend?.();
      await qa('rebuy-controls').waitFor({ timeout: 8000 });
      await settle(page, 600);
      for (const k of ['casual-rebuy', 'casual-stand']) {
        const b = await qa(k).boundingBox();
        check(inView(b, w, h) && b.height >= 44, id, `busted: ${k} in view, ${b ? Math.round(b.height) : 0}px high`);
      }
      const top = await qa('casual-rebuy').evaluate((el) => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return el.contains(hit);
      });
      check(top, id, 'busted: rebuy button is the topmost element at its centre');
      await shot(page, `public-table/${id}-4-busted`);
      await qa('casual-rebuy').click();
      await page.waitForTimeout(300);
      check(room.sent.some((m) => m.type === 'game:requestRebuy'), id, 'busted: rebuy request sent');
      check(page.errors.filter((e) => !/WebSocket|ERR_ABORTED|favicon/.test(e)).length === 0, id, `no page errors ${page.errors.join(' | ')}`);
    } catch (e) {
      check(false, id, `public flow threw: ${String(e).split('\n')[0]}`);
    } finally {
      await page.context().close();
      room.table.dispose();
    }

    // 5: the own turn starts while the sticker menu is open: it stays open, the actions stay usable.
    const scene = await heroTurnScene(browser, { w, h, dpr });
    try {
      const p = scene.page;
      const trigger = p.locator('[data-qa="sticker-trigger"]');
      const turnOf = async (seat, later) => {
        scene.room.patch = (st) => ({ ...st, activeSeatIndex: seat, actionSeq: st.actionSeq + later });
        scene.room.resend();
        await settle(p, 600);
      };
      await turnOf(1, 1);
      await ((await trigger.isVisible()) ? trigger : p.locator('.kyoto-seat.is-hero').first()).click();
      await settle(p, 500);
      check(await stickersOpen(p), id, 'turn: sticker menu opens while others play');
      await turnOf(0, 2);
      check(await stickersOpen(p), id, 'turn: it stays open when the own turn starts');
      const actions = await p.evaluate(() => [...document.querySelectorAll('button')].filter((b) => /^(Fold|Call|Raise|Check)/.test(b.textContent.trim()))
        .map((b) => { const r = b.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { t: b.textContent.trim(), free: r.width > 0 && b.contains(hit) }; }));
      check(actions.length > 0 && actions.every((a) => a.free), id, `turn: action buttons not covered (${actions.map((a) => a.t + (a.free ? '' : '!')).join(', ')})`);
      await shot(p, `public-table/${id}-5-turn-stickers`);
    } catch (e) {
      check(false, id, `turn scene threw: ${String(e).split('\n')[0]}`);
    } finally {
      await scene.page.context().close();
      scene.room.table.dispose();
    }

    // 6: "Nächster Tisch" asks for another table than the one on the screen.
    const next = await openPage(browser, { w, h, dpr });
    const first = await new MockRoom({ roomCode: code, frozen: false, timings: { botThinkMs: 2500 } }).init();
    try {
      await first.attach(next);
      const asked = [];
      await next.route('**/api/match/watch', (route) => {
        const { exclude } = route.request().postDataJSON();
        asked.push(exclude);
        return route.fulfill({ json: { roomCode: exclude ? 'CASUAL-B2B2C3D4' : code } });
      });
      await next.goto(`${BASE}/`);
      await next.locator('[data-qa="casual-public"]').click();
      await next.locator('[data-qa="next-table"]').click();
      await next.waitForURL('**/room/CASUAL-B2B2C3D4');
      check(asked.at(-1) === code, id, 'watch: the next table is another one');
    } catch (e) {
      check(false, id, `next table threw: ${String(e).split('\n')[0]}`);
    } finally {
      await next.context().close();
      first.table.dispose();
    }
  }
} finally {
  await browser.close();
}
console.log(fails.length ? `\n${fails.length} FAILED\n${fails.join('\n')}` : '\nall public table checks passed');
process.exit(fails.length ? 1 : 0);
