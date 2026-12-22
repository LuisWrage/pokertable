/**
 * Reference showdown, frame by frame. Heads-up 10/20: hero 8d 7h, Sora 3h Ks, board 3c Jh 6s 5s Kc. Call 10
 * preflop, flop and turn checked, Sora bets 20 on the river, hero calls. Sora wins with two pair, 2.040 : 1.960.
 * A recorder in the page notes on every animation frame what is visible (callouts, street bets, chip flights,
 * shown cards, winner mark, win amount, status line), so the order of the phases can be read without guessing.
 *   node scripts/qa/showdown.mjs <WxH,...> [tag] [reduce]
 */
import { launch, openPage, MockRoom, BASE, riggedDeck, defaultPolicy, settle, shot } from './harness.mjs';

const sizes = (process.argv[2] ?? '393x852').split(',').map((s) => s.split('x').map(Number));
const tag = process.argv[3] ?? 'showdown';
const reduce = process.argv[4] === 'reduce';
const fails = [];
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) fails.push(msg);
};

const RECORDER = () => {
  window.__rec = { on: false, t0: 0, frames: [] };
  const box = (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; };
  const vis = (el) => { let op = 1; for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || cs.display === 'none') return 0; op *= Number(cs.opacity); } return op; };
  const tick = () => {
    const R = window.__rec;
    if (R.on) {
      const q = (s) => [...document.querySelectorAll(s)];
      R.frames.push({
        t: Math.round(performance.now() - R.t0),
        callouts: q('[data-qa="seat-callout"]').filter((el) => vis(el) > 0.3).map((el) => el.textContent),
        bets: q('.kyoto-bet-amount').filter((el) => vis(el) > 0.3).map((el) => el.textContent),
        flights: q('.kyoto-flight').filter((el) => vis(el) > 0.05).map(box),
        // Phone: a sweep runs below the community cards (`is-under`), so it can never cover an index there.
        above: q('.kyoto-flight:not(.is-under)').filter((el) => vis(el) > 0.05).map(box),
        oppFaces: q('img.kyoto-card[src*="3H"], img.kyoto-card[src*="KS"]').filter((el) => { if (vis(el) < 0.5) return false; const m = new DOMMatrixReadOnly(getComputedStyle(el.closest('.kyoto-pcard-flip') ?? el).transform); return !(m.m11 < 0); }).length,
        shown: q('[data-qa="shown-cards"], .m-opp-shown, .kyoto-shown-cards, .kyoto-table-show').filter((el) => vis(el) > 0.5).length,
        winner: q('[data-qa="winner"]').filter((el) => vis(el) > 0.3).length,
        winAmt: q('[data-qa="win-amount"]').filter((el) => vis(el) > 0.3).map((el) => el.textContent),
        pot: q('[data-qa="pot"]').filter((el) => vis(el) > 0.3).map((el) => el.textContent.replace(/\s+/g, ' ').trim()),
        status: q('.kyoto-turn-text, .m-status, [data-qa="status-line"]').map((el) => el.textContent.trim()).filter(Boolean),
        line: q('[data-qa="winner-line"]').filter((el) => vis(el) > 0.3).map((el) => ({ text: el.textContent.trim(), box: box(el) })),
        stacks: q('[data-qa="seat"] .kyoto-player-stack').map((el) => el.textContent),
        corners: q('.kyoto-stage img.kyoto-card[alt]').filter((el) => el.alt && vis(el) > 0.5).map((el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.width * 0.42, r.height * 0.36]; }).filter((r) => r[2] > 4),
      });
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

const browser = await launch();
for (const [w, h] of sizes) {
  const id = `${w}x${h}${reduce ? '-reduced' : ''}`;
  const deck = riggedDeck([['3H', 'KS'], ['8D', '7H']], ['3C', 'JH', '6S', '5S', 'KC']);
  const room = await new MockRoom({ seats: 2, sb: 10, bb: 20, stack: 2000, names: ['Sora'], decks: [deck], timings: { showdownHoldMs: 20_000, showWindowMs: 20_000 } }).init();
  const page = await openPage(browser, { w, h, dpr: 1, reducedMotion: reduce ? 'reduce' : 'no-preference' });
  await page.addInitScript(RECORDER);
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForFunction(() => !!document.querySelector('[data-qa="seat"], [data-qa="portrait-table"], .kyoto-stage'), null, { timeout: 15000 });
  await room.fill(0);
  await room.seatHero(0, 'Hero');
  await room.start();
  await settle(page, 1500);
  const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  const press = async (sel) => { const b = page.locator(sel).first(); await b.waitFor({ timeout: 5000 }); if (coarse) await b.tap(); else await b.click(); };
  const policy = (st, seat) => (st.street === 'river' && st.currentHighBet === 0 ? ['bet', 20] : defaultPolicy(st, seat));
  await room.runTo(0, policy);
  await press('[data-action="call"]');
  for (const street of ['flop', 'turn']) {
    await room.runTo(0, policy);
    await settle(page, 1100);
    check(room.state().street === street, `${id} ${street} reached`);
    await press('[data-action="check"]');
  }
  await room.runTo(0, policy);
  await settle(page, 1200);
  check(room.state().street === 'river' && room.state().currentHighBet === 20, `${id} river: Sora bet 20`);
  await shot(page, `${tag}/${id}-0-before-call`);
  await page.evaluate(() => { window.__rec.frames = []; window.__rec.t0 = performance.now(); window.__rec.on = true; });
  const t0 = Date.now();
  await press('[data-action="call"]');
  const marks = [120, 350, 600, 900, 1300, 1800, 2400, 3100];
  let st = null;
  for (const m of marks) {
    if (m === 3100) st = room.state();
    const wait = m - (Date.now() - t0);
    if (wait > 0) await page.waitForTimeout(wait);
    await shot(page, `${tag}/${id}-t${String(m).padStart(4, '0')}`);
  }
  await page.waitForTimeout(300);
  const frames = await page.evaluate(() => { window.__rec.on = false; return window.__rec.frames; });
  check(st.street === 'showdown', `${id} showdown reached (${st.street})`);
  check(JSON.stringify(st.seats.map((s) => s.stack)) === JSON.stringify([1960, 2040]), `${id} stacks 1.960 / 2.040 (${st.seats.map((s) => s.stack)})`);

  const first = (f) => frames.find(f)?.t ?? null;
  const last = (f) => { let t = null; for (const fr of frames) if (f(fr)) t = fr.t; return t; };
  const tl = {
    frames: frames.length,
    callShown: first((f) => f.callouts.includes('Call')),
    callGone: last((f) => f.callouts.includes('Call')),
    betsGone: first((f) => f.bets.length === 0),
    flightFirst: first((f) => f.flights.length > 0),
    flightLast: last((f) => f.flights.length > 0),
    cardsShown: first((f) => f.oppFaces > 0 || f.shown > 0),
    winnerMark: first((f) => f.winner > 0),
    winCallout: first((f) => f.callouts.includes('WIN')),
    winAmount: first((f) => f.winAmt.length > 0),
    winnerLine: first((f) => f.line.length > 0),
    stacksFinal: first((f) => f.stacks.some((s) => s.replace(/\D/g, '') === '2040')),
  };
  console.log(`${id} timeline (ms after the call tap): ${JSON.stringify(tl)}`);
  console.log(`${id} status lines: ${[...new Set(frames.flatMap((f) => f.status))].join(' | ')}`);
  console.log(`${id} winner line: ${JSON.stringify([...new Set(frames.flatMap((f) => f.line.map((l) => l.text)))])}`);
  // Order: last action -> bets collected -> cards shown -> win marked -> pot paid.
  if (!reduce) {
    check(tl.callShown !== null, `${id} the closing call is shown`);
    check(tl.cardsShown !== null && tl.betsGone !== null && tl.betsGone <= tl.cardsShown + 60, `${id} bets are collected before the cards show (${tl.betsGone} <= ${tl.cardsShown})`);
    check(tl.winnerMark !== null && tl.cardsShown !== null && tl.cardsShown <= tl.winnerMark, `${id} cards show before the win is marked (${tl.cardsShown} <= ${tl.winnerMark})`);
    check(tl.callGone !== null && tl.winnerMark !== null && tl.callGone <= tl.winnerMark + 60, `${id} "Call" is gone when the win is marked (${tl.callGone} <= ${tl.winnerMark})`);
    check(tl.stacksFinal !== null && tl.winnerMark !== null && tl.winnerMark <= tl.stacksFinal, `${id} the win is marked before the pot is paid (${tl.winnerMark} <= ${tl.stacksFinal})`);
  }
  check(tl.winnerLine !== null, `${id} a winner line names winner and hand`);
  // Chip flights above the cards never cross the index corner (top left quarter) of a face-up card.
  let crossed = 0;
  for (const f of frames) for (const fl of f.above) {
    const corners = f.corners;
    const cx = fl[0] + fl[2] / 2, cy = fl[1] + fl[3] / 2;
    const hitC = corners.find((c) => cx > c[0] - 4 && cx < c[0] + c[2] + 4 && cy > c[1] - 4 && cy < c[1] + c[3] + 4);
    if (hitC) { crossed++; if (process.env.DEBUG) console.log(`  t=${f.t} chip ${Math.round(cx)},${Math.round(cy)} on corner ${hitC.map(Math.round)}`); }
  }
  check(crossed === 0, `${id} no chip flight crosses a card index (${crossed} frames)`);
  check(page.errors.length === 0, `${id} no page errors ${page.errors.slice(0, 2)}`);
  await page.context().close();
}
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall showdown checks passed');
process.exit(fails.length ? 1 : 0);
