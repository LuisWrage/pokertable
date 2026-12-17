/**
 * The "+N" win label of an opponent in portrait: every seat wins once (the others fold), and on every frame the
 * label is visible it must not lie on the WIN callout, another callout, a stool, an opponent hand, a bet, the
 * board, the pot, the own cards or the hand strength, and must stay inside the window.
 *   node scripts/qa/win-label.mjs <WxH,...> [seats,...] [tag]
 */
import { launch, openPage, MockRoom, BASE, heroDeck, settle, shot } from './harness.mjs';

const sizes = (process.argv[2] ?? '375x667,393x852').split(',').map((s) => s.split('x').map(Number));
const seatCounts = (process.argv[3] ?? '6,9').split(',').map(Number);
const tag = process.argv[4] ?? 'win-label';
const fails = [];
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };

const RECORDER = () => {
  window.__win = { hits: {}, frames: 0, box: null };
  const vis = (el) => { let op = 1; for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || cs.display === 'none') return 0; op *= Number(cs.opacity); } return op; };
  const tick = () => {
    const W = window.__win;
    const label = [...document.querySelectorAll('[data-qa="win-amount"]')].find((el) => vis(el) > 0.35);
    if (label) {
      W.frames++;
      const a = label.getBoundingClientRect();
      W.box = [Math.round(a.left), Math.round(a.top), Math.round(a.right), Math.round(a.bottom)];
      if (a.left < 2 || a.right > innerWidth - 2 || a.top < 2) W.hits['cut by the window'] = (W.hits['cut by the window'] ?? 0) + 1;
      const groups = { callout: '[data-qa="seat-callout"]', 'opponent hand': '.m-opp-cards img', bet: '.kyoto-bet-amount, .m-bet .kyoto-chip-cluster > *', board: '.kyoto-board-slot', pot: '[data-qa="pot"]', 'own cards': '[data-qa="hero-cards"] .kyoto-card', 'hand strength': '.m-hand .kyoto-hand-label, .m-hand .kyoto-hand-detail', hud: '.m-hud-mid > *, .m-hud button', puck: '[data-qa="dealer-puck"]', 'sticker button': '[data-qa="sticker-trigger"]' };
      for (const [name, sel] of Object.entries(groups)) for (const el of document.querySelectorAll(sel)) {
        if (vis(el) < 0.3) continue;
        const b = el.getBoundingClientRect();
        if (b.width < 2 || b.height < 2) continue;
        if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) W.hits[name] = (W.hits[name] ?? 0) + 1;
      }
      for (const el of document.querySelectorAll('[data-qa="seat"] .kyoto-seat-body')) {
        const b = el.getBoundingClientRect();
        const cx = b.left + b.width / 2; const cy = b.top + b.height / 2;
        const nx = Math.min(Math.max(cx, a.left), a.right); const ny = Math.min(Math.max(cy, a.top), a.bottom);
        if (Math.hypot(cx - nx, cy - ny) < b.width / 2 - 0.5) W.hits.stool = (W.hits.stool ?? 0) + 1;
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

const browser = await launch();
for (const seats of seatCounts) for (const [w, h] of sizes) {
  for (let k = 1; k < seats; k++) {
    const id = `${seats}max-${w}x${h}-seat${k}`;
    const room = await new MockRoom({ seats, sb: 50, bb: 100, stack: 10000, decks: [heroDeck(seats)] }).init();
    const page = await openPage(browser, { w, h, dpr: 1 });
    await page.addInitScript(RECORDER);
    await room.attach(page);
    await page.goto(`${BASE}/room/CLUB-QA234`);
    await page.waitForSelector('[data-qa="portrait-table"]');
    await room.fill(0);
    await room.seatHero(0);
    await room.start();
    // Seat k raises (or simply stays in as the big blind), everybody else gives up.
    const policy = (st, seat) => {
      const facing = st.currentHighBet > seat.currentBet;
      if (st.activeSeatIndex === k) return st.currentHighBet <= st.config.bigBlind && facing ? ['raise', 300] : facing ? ['call'] : st.currentHighBet <= st.config.bigBlind ? ['raise', 300] : ['check'];
      return facing ? ['fold'] : ['check'];
    };
    for (let round = 0; round < 6 && room.state().street !== 'waiting' && !room.state().lastHandLog?.winners?.length; round++) {
      await room.runTo(0, policy);
      const st = room.state();
      if (st.activeSeatIndex !== 0) break;
      await settle(page, 350);
      const fold = page.locator('[data-action="fold"]').first();
      const checkBtn = page.locator('[data-action="check"]').first();
      if (st.currentHighBet > st.seats[0].currentBet) await fold.tap(); else await checkBtn.tap();
      await page.waitForTimeout(250);
    }
    await page.waitForTimeout(900);
    await shot(page, `${tag}/${id}`);
    await page.waitForTimeout(1900);
    const r = await page.evaluate(() => window.__win);
    const winners = room.state().lastHandLog?.winners?.map((x) => x.seatIndex ?? x.playerId) ?? [];
    const hits = Object.entries(r.hits).map(([n, c]) => `${n} (${c} frames)`).join(', ');
    check(r.frames > 20, `${id}: the win label was shown (${r.frames} frames, winner ${winners}, box ${JSON.stringify(r.box)})`);
    check(hits === '', `${id}: the win label lies on nothing ${hits}`);
    check(page.errors.length === 0, `${id}: no page errors ${page.errors.slice(0, 2)}`);
    await page.context().close();
  }
}
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall win label checks passed');
process.exit(fails.length ? 1 : 0);
