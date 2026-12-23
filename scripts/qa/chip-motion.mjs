/**
 * Chips between stack, bet spot and pot, frame by frame on a stepped clock (phone portrait).
 *   node scripts/qa/chip-motion.mjs [WxH,...] [seats]
 * The page clock is paused and moved on by one display frame at a time, so every frame is measured and the result
 * never depends on the machine. Checked for a call, a raise through the amount row, a fast call right before the
 * street change, two sweeps (empty board, cards on the board) and a won pot:
 *   - the table never moves by itself: the stage keeps its layout size, the raise only transforms it
 *   - one chip size everywhere (table coordinates); a pile starts and lands exactly where the resting pile lies
 *   - no jump: the first frame of a flight covers less than a quarter of its way
 *   - nothing blinks: a flight is never transparent before it has landed, and a bet that leaves is always drawn
 *   - the sweep starts after the last call has landed; the pot grows when the chips arrive, not before
 *   - new community cards appear after the sweep; chips pass below the cards
 */
import { launch, openPage, MockRoom, BASE, shot, defaultPolicy } from './harness.mjs';

const sizes = (process.argv[2] ?? '393x852,393x660,360x740').split(',').map((s) => s.split('x').map(Number));
const seatList = (process.argv[3] ?? '6,9').split(',').map(Number);
const FRAME = 16;
const fails = [];

async function run(browser, w, h, seats) {
  const id = `${w}x${h} ${seats}-max`;
  const check = (ok, msg) => {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${id} ${msg}`);
    if (!ok) fails.push(`${id} ${msg}`);
  };
  const room = await new MockRoom({ seats, frozen: false, timings: { showdownHoldMs: 60000 } }).init();
  const page = await openPage(browser, { w, h, dpr: 1, floppy: 'off' }); // he moves with the engine that is taken away below
  // The browser's own animation engine ignores the stepped clock; without it framer-motion falls back to its script loop.
  await page.addInitScript(() => { delete Element.prototype.animate; });
  await page.clock.install({ time: Date.now() });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForFunction(() => !!document.querySelector('[data-qa="portrait-table"]'), null, { timeout: 15000 });
  await room.fill(0);
  await room.seatHero(0);
  await room.start();
  const raiseOnce = (st) => (st.currentHighBet <= 10 ? ['raise', 25] : ['call']);
  await room.runTo(0, raiseOnce);
  await page.waitForTimeout(2200);
  await page.clock.pauseAt(Date.now() + 3000);
  await page.clock.runFor(400);

  const probe = () => page.evaluate(() => {
    const stage = document.querySelector('[data-qa="portrait-table"]');
    // Everything in the table's own coordinates: after a raise the whole stage glides back down (a CSS transition,
    // which runs in real time, not on the stepped clock), and that is no movement of a chip on the table.
    const s0 = stage.getBoundingClientRect();
    const k = s0.width / stage.offsetWidth;
    const own = (x, y) => ({ x: (x - s0.x) / k, y: (y - s0.y) / k });
    const discs = (el) => [...el.querySelectorAll('.kyoto-chip-disc')].map((d) => {
      const r = d.getBoundingClientRect();
      return { ...own(r.x + r.width / 2, r.y + r.height / 2), w: r.width / k };
    });
    // Anchor of a pile = the zero-size element it hangs on.
    const ids = (window.__flightIds ??= new WeakMap());
    const idOf = (el) => { if (!ids.has(el)) ids.set(el, (window.__flightN = (window.__flightN ?? 0) + 1)); return ids.get(el); };
    const at = (el) => { const r = el.getBoundingClientRect(); return own(r.x, r.y); };
    return {
      stage: { w: stage.offsetWidth, h: stage.offsetHeight },
      flights: [...stage.querySelectorAll('.kyoto-flight')].map((f) => ({
        ...at(f), id: idOf(f), op: Number(getComputedStyle(f).opacity), landed: f.classList.contains('is-landed'), z: Number(getComputedStyle(f).zIndex), n: discs(f).length, size: discs(f)[0]?.w ?? 0,
      })),
      bets: [...stage.querySelectorAll('.m-bet')].map((b) => ({ ...at(b), n: discs(b).length, size: discs(b)[0]?.w ?? 0, text: b.textContent })),
      pot: [...stage.querySelectorAll('[data-qa="pot-pile"]')].map((b) => ({ ...at(b), n: discs(b).length, size: discs(b)[0]?.w ?? 0 }))[0] ?? null,
      cards: [...stage.querySelectorAll('[data-qa="board-card"]')].filter((c) => Number(getComputedStyle(c).opacity) > 0.05).length,
      boardZ: Number(getComputedStyle(stage.querySelector('.kyoto-board')).zIndex),
    };
  });
  const film = async (frames, tag, every = 0) => {
    // The room answers over a socket: let the snapshot arrive before the clock moves.
    await new Promise((r) => setTimeout(r, 80));
    const out = [];
    for (let i = 0; i < frames; i++) {
      await page.clock.runFor(FRAME);
      out.push(await probe());
      if (every && i % every === 0) await shot(page, `chip-motion/${w}x${h}-${seats}-${tag}-${String(i).padStart(3, '0')}`);
    }
    return out;
  };
  const near = (a, b, d = 1.2) => Math.hypot(a.x - b.x, a.y - b.y) <= d;
  const common = (frames, tag, base) => {
    check(frames.every((f) => f.stage.w === base.stage.w && f.stage.h === base.stage.h), `${tag}: the table keeps its size`);
    const seen = frames.flatMap((f) => f.flights);
    check(seen.length > 0, `${tag}: chips fly (${seen.length} samples)`);
    check(seen.every((f) => f.landed || f.op > 0.99), `${tag}: no pile fades before it has landed`);
    const sizes_ = new Set([...seen, ...frames.flatMap((f) => [...f.bets, ...(f.pot ? [f.pot] : [])])].filter((p) => p.size).map((p) => Math.round(p.size * 4) / 4));
    check(sizes_.size === 1, `${tag}: one chip size (${[...sizes_].join(', ')})`);
  };

  // ---- 1. raise through the amount row ----
  const rest = await probe();
  await page.locator('[data-action="open-raise"]').tap();
  const opened = await film(24, 'open');
  check(opened.every((f) => f.stage.w === rest.stage.w && f.stage.h === rest.stage.h), 'amount row: the table is not laid out again');
  await page.clock.runFor(400);
  await page.locator('[data-preset]').nth(1).tap();
  await page.clock.runFor(200);
  await page.locator('.m-btn--raise').tap();
  const raise = await film(40, 'raise', w === 393 && seats === 6 ? 4 : 0);
  common(raise, 'raise', rest);
  const own = raise.filter((f) => f.flights.length).map((f) => f.flights.at(-1));
  const spot = raise.at(-1).bets.find((b) => Math.abs(b.x - rest.stage.w / 2) < 3);
  check(!!spot && near(own.at(-1), spot), `raise: the flight ends on the resting pile (${own.at(-1)?.x.toFixed(1)},${own.at(-1)?.y.toFixed(1)} / ${spot?.x.toFixed(1)},${spot?.y.toFixed(1)})`);

  // ---- 2. everybody calls at once: the last calls and the street change arrive within a few milliseconds ----
  await page.clock.runFor(600);
  await room.runTo(0, defaultPolicy);
  const sweep = await film(110, 'sweep', w === 393 && seats === 6 ? 4 : 0);
  common(sweep, 'sweep', rest);
  const resting = [...raise.at(-1).bets];
  const lastPot = sweep.at(-1).pot;
  check(!!lastPot && sweep.at(-1).flights.length === 0, 'sweep: all chips lie in the pot');
  const potFrame = sweep.findIndex((f) => f.pot);
  const landed = sweep.findIndex((f) => f.flights.some((x) => x.landed && lastPot && near(x, lastPot, 2)));
  check(potFrame >= 0 && landed >= 0 && potFrame >= landed, `sweep: the pot grows when the chips arrive (pot frame ${potFrame}, first landing ${landed})`);
  // Every bet spot keeps its chips until its own pile leaves: no frame without a pile while nothing has left yet.
  const holes = [];
  for (const b of resting) {
    let left = false;
    for (const [i, f] of sweep.entries()) {
      const here = [...f.bets, ...f.flights].some((p) => near(p, b, 6) && p.n > 0);
      if (!here) left = true;
      else if (left && f.flights.some((p) => near(p, b, 0.5) && !p.landed && p.n > 0 && i > 2)) { holes.push(`${b.text}@${i}`); break; }
    }
  }
  check(holes.length === 0, `sweep: no pile disappears and comes back (${holes.join(' ') || 'none'})`);
  const firstCard = sweep.findIndex((f) => f.cards > 0);
  const lastFly = sweep.findLastIndex((f) => f.flights.some((x) => !x.landed));
  check(firstCard > lastFly, `sweep: the flop comes after the sweep (card frame ${firstCard}, last chip frame ${lastFly})`);
  check(sweep.at(-1).cards === 3, 'sweep: three cards on the board');

  // ---- 3. bets with cards on the board: chips pass below them ----
  await page.clock.runFor(1200);
  await page.locator('[data-action="open-raise"]').tap();
  await page.clock.runFor(700);
  await page.locator('.m-btn--raise').tap();
  await new Promise((r) => setTimeout(r, 80));
  await page.clock.runFor(900);
  await room.runTo(0, defaultPolicy);
  const second = await film(110, 'under', w === 393 && seats === 6 ? 4 : 0);
  common(second, 'under the board', rest);
  const crossing = second.flatMap((f) => f.flights.filter((x) => x.z < 14).map((x) => x.z < f.boardZ));
  check(crossing.length > 0 && crossing.every(Boolean), 'under the board: swept chips are drawn below the cards');
  check(second.findIndex((f) => f.cards === 4) > second.findLastIndex((f) => f.flights.some((x) => !x.landed)), 'under the board: the turn comes after the sweep');

  // ---- 4. everybody folds: the pot goes to the hero ----
  await page.clock.runFor(1500);
  await page.locator('[data-action="open-raise"]').tap();
  await page.clock.runFor(700);
  await page.locator('.m-btn--raise').tap();
  await new Promise((r) => setTimeout(r, 80));
  await page.clock.runFor(900);
  await room.runTo(0, () => ['fold']);
  const win = await film(100, 'win', w === 393 && seats === 6 ? 5 : 0);
  common(win, 'win', rest);

  // Smooth start: no flight covers more than a quarter of its way in one frame.
  for (const [tag, frames] of [['raise', raise], ['sweep', sweep], ['under the board', second], ['win', win]]) {
    let worst = 0;
    for (let i = 1; i < frames.length; i++) {
      // The same pile in both frames: one may land in the very frame in which the next one starts elsewhere.
      for (const b of frames[i].flights) {
        const a = frames[i - 1].flights.find((f) => f.id === b.id);
        if (a) worst = Math.max(worst, Math.hypot(a.x - b.x, a.y - b.y));
      }
    }
    check(worst < w * 0.09, `${tag}: no jump between two frames (largest step ${worst.toFixed(1)}px)`);
  }
  check(page.errors.length === 0, `no page errors ${page.errors.slice(0, 2).join(' | ')}`);
  await page.context().close();
}

const browser = await launch();
// Two rooms at a time: the clock is stepped, so sharing the machine does not change a result.
const jobs = sizes.flatMap(([w, h]) => seatList.map((n) => [w, h, n]));
await Promise.all([0, 1].map(async () => { for (let j = jobs.shift(); j; j = jobs.shift()) await run(browser, ...j).catch((e) => { fails.push(`${j.join(' ')} ${e.message}`); console.log(`FAIL ${j.join(' ')} ${e.message}`); }); }));
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED\n${fails.join('\n')}` : '\nall ok');
process.exit(fails.length ? 1 : 0);
