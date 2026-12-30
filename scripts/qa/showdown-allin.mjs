/**
 * All-in runout, frame by frame. Heads-up 10/20: hero 8d 7h, Sora 3h Ks, board 3c Jh 6s 5s Kc. Sora shoves
 * preflop, hero calls; the board runs out street by street. Order that must hold: hands open once, flop, turn,
 * river each dealt once, then the result is read (winner mark), then the pot is paid. No card is dealt, turned
 * or thrown a second time; the result is never announced before the river lies on the table.
 *   node scripts/qa/showdown-allin.mjs <WxH,...> [tag] [reduce]
 */
import { launch, openPage, MockRoom, BASE, riggedDeck, defaultPolicy, settle, shot } from './harness.mjs';

const sizes = (process.argv[2] ?? '393x852').split(',').map((s) => s.split('x').map(Number));
const tag = process.argv[3] ?? 'showdown-allin';
const reduce = process.argv[4] === 'reduce';
const fails = [];
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };
const BOARD = ['3C', 'JH', '6S', '5S', 'KC'];

const RECORDER = () => {
  window.__rec = { on: false, t0: 0, frames: [], added: {}, anims: [] };
  const codeOf = (img) => img?.getAttribute('src')?.match(/([2-9TJQKA][CDHS])\.svg/)?.[1] ?? '';
  const vis = (el) => { let op = 1; for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || cs.display === 'none') return 0; op *= Number(cs.opacity); } return op; };
  const faceUp = (el) => { if (vis(el) < 0.5) return false; let flipped = false; for (let e = el; e && !e.classList?.contains('kyoto-stage'); e = e.parentElement) { const m = new DOMMatrixReadOnly(getComputedStyle(e).transform); if (m.m11 < 0) flipped = !flipped; } const r = el.getBoundingClientRect(); return !flipped && r.width > 3; };
  // Every card image that enters the DOM while recording, by card: a second entry is a second deal / throw.
  new MutationObserver((list) => {
    const R = window.__rec; if (!R.on) return;
    for (const m of list) for (const n of m.addedNodes) {
      if (n.nodeType !== 1) continue;
      for (const img of [n, ...n.querySelectorAll('img.kyoto-card[alt]')]) {
        if (!(img.matches && img.matches('img.kyoto-card[alt]')) || !img.alt || img.closest('.kd-group, .kyoto-ledger-hands, [role="dialog"]')) continue;
        (R.added[codeOf(img)] ??= []).push(Math.round(performance.now() - R.t0));
      }
    }
  }).observe(document, { childList: true, subtree: true });
  document.addEventListener('animationstart', (e) => {
    const R = window.__rec; if (!R.on) return;
    const img = e.target.matches?.('img.kyoto-card[alt]') ? e.target : e.target.querySelector?.('img.kyoto-card[alt]');
    const host = e.target.closest?.('[data-qa="board-card"], .kyoto-table-show, .m-opp-cards, .m-hero-card, .pt-hc, [data-qa="hero-cards"]');
    if (host || img) R.anims.push({ t: Math.round(performance.now() - R.t0), name: e.animationName, card: codeOf(img), cls: String(e.target.className).slice(0, 40) });
  }, true);
  const tick = () => {
    const R = window.__rec;
    if (R.on) {
      const q = (s) => [...document.querySelectorAll(s)];
      const faces = q('.kyoto-stage img.kyoto-card[alt]').filter((el) => el.alt && faceUp(el)).map(codeOf);
      R.frames.push({
        t: Math.round(performance.now() - R.t0),
        faces,
        callouts: q('[data-qa="seat-callout"]').filter((el) => vis(el) > 0.3).map((el) => el.textContent),
        winner: q('[data-qa="winner"]').filter((el) => vis(el) > 0.3).length,
        winCards: q('.is-winning-card, [data-winning="true"]').filter((el) => vis(el) > 0.3).length,
        line: q('[data-qa="winner-line"]').filter((el) => vis(el) > 0.3).map((el) => el.textContent.trim()),
        tags: q('[data-qa="seat"] .kyoto-player-tag, [data-qa="seat"] .kyoto-seat-tag').filter((el) => vis(el) > 0.3).map((el) => el.textContent.trim()),
        stacks: q('[data-qa="seat"] .kyoto-player-stack').map((el) => el.textContent.replace(/\D/g, '')),
        pre: q('.m-dock--pre button, .kyoto-preactions button').filter((el) => vis(el) > 0.3).length,
      });
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

const browser = await launch();
for (const [w, h] of sizes) {
  const id = `${w}x${h}${reduce ? '-reduced' : ''}`;
  const deck = riggedDeck([['3H', 'KS'], ['8D', '7H']], BOARD);
  const room = await new MockRoom({ seats: 2, sb: 10, bb: 20, stack: 2000, names: ['Sora'], decks: [deck], timings: { runoutStepMs: 1200, showdownHoldMs: 20000 } }).init();
  const page = await openPage(browser, { w, h, dpr: 1, reducedMotion: reduce ? 'reduce' : 'no-preference' });
  await page.addInitScript(RECORDER);
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForFunction(() => !!document.querySelector('[data-qa="seat"], [data-qa="portrait-table"], .kyoto-stage:not([data-bare])'), null, { timeout: 15000 });
  await room.fill(0);
  await room.seatHero(0, 'Hero');
  await room.start();
  await settle(page, 1500);
  const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  const shove = (st, seat) => (st.street === 'preflop' ? ['allin'] : defaultPolicy(st, seat));
  await room.runTo(0, shove);
  if (!room.state().seats.some((x) => x && x.status === 'allin')) {
    // The hero opens heads-up: limp, then Sora shoves.
    const limp = page.locator('[data-action="call"]').first();
    await limp.waitFor({ timeout: 5000 });
    if (coarse) await limp.tap(); else await limp.click();
    await settle(page, 400);
    await room.runTo(0, shove);
  }
  await settle(page, 1200);
  check(room.state().seats.some((s) => s && s.status === 'allin'), `${id} Sora is all-in before the call`);
  await shot(page, `${tag}/${id}-0-before-call`);
  await page.evaluate(() => { const R = window.__rec; R.frames = []; R.added = {}; R.anims = []; R.t0 = performance.now(); R.on = true; });
  const t0 = Date.now();
  const btn = page.locator('[data-action="call"], [data-action="allin"]').first();
  await btn.waitFor({ timeout: 5000 });
  if (coarse) await btn.tap(); else await btn.click();
  for (const m of [300, 900, 1500, 2100, 2700, 3300, 3900, 4400, 4900, 5600, 6400]) {
    const wait = m - (Date.now() - t0);
    if (wait > 0) await page.waitForTimeout(wait);
    await shot(page, `${tag}/${id}-t${String(m).padStart(4, '0')}`);
  }
  const st = room.state();
  const rec = await page.evaluate(() => { const R = window.__rec; R.on = false; return { frames: R.frames, added: R.added, anims: R.anims }; });
  const frames = rec.frames;
  check(st.street === 'showdown', `${id} showdown reached (${st.street})`);
  check(JSON.stringify(st.seats.map((s) => s.stack)) === JSON.stringify([0, 4000]), `${id} stacks 0 / 4.000 (${st.seats.map((s) => s.stack)})`);
  const first = (f) => frames.find(f)?.t ?? null;
  const boardN = (f) => BOARD.filter((c) => f.faces.includes(c)).length;
  const tl = {
    frames: frames.length,
    handsOpen: first((f) => f.faces.includes('3H') && f.faces.includes('KS')),
    flop: first((f) => boardN(f) >= 3),
    turn: first((f) => boardN(f) >= 4),
    river: first((f) => boardN(f) >= 5),
    callShown: first((f) => f.callouts.some((c) => /Call|All-In/i.test(c))),
    winnerMark: first((f) => f.winner > 0 || f.winCards > 0 || f.callouts.includes('WIN')),
    winnerLine: first((f) => f.line.length > 0),
    handName: first((f) => f.tags.some((t) => /Paar|Karte|Hoch/i.test(t))),
    paid: first((f) => f.stacks.includes('4000')),
    preActions: frames.filter((f) => f.pre > 0).length,
  };
  console.log(`${id} timeline (ms after the call tap): ${JSON.stringify(tl)}`);
  console.log(`${id} winner line: ${JSON.stringify([...new Set(frames.flatMap((f) => f.line))])}`);
  console.log(`${id} card entries: ${JSON.stringify(rec.added)}`);
  if (process.env.DEBUG) console.log(`${id} card animations: ${JSON.stringify(rec.anims)}`);
  if (!reduce) check(tl.callShown !== null && tl.callShown <= tl.handsOpen, `${id} the closing call shows before the hands open (${tl.callShown} <= ${tl.handsOpen})`);
  check(tl.handsOpen !== null && tl.flop !== null && tl.handsOpen <= tl.flop + 60, `${id} the hands open before the flop (${tl.handsOpen} <= ${tl.flop})`);
  check(tl.flop < tl.turn && tl.turn < tl.river, `${id} flop, turn and river come one after another (${tl.flop} < ${tl.turn} < ${tl.river})`);
  if (!reduce) {
    // From the first card of a street to the first of the next. A machine that draws slowly shows a street late: it can
    // have come right after the frame before, so the time counts from there.
    const since = (n) => frames[frames.findIndex((f) => boardN(f) >= n) - 1]?.t ?? 0;
    const read = [tl.turn - since(1), tl.river - since(4)];
    check(read.every((ms) => ms > 700), `${id} each street has time to be read (${read.join(' / ')} ms)`);
    check(tl.winnerMark !== null && tl.winnerMark - tl.river >= 450, `${id} the win is marked after the river was read (${tl.river} + ${tl.winnerMark - tl.river} ms)`);
    check(tl.winnerLine !== null && tl.winnerLine >= tl.river + 300, `${id} the winner line waits for the river (${tl.winnerLine} vs ${tl.river})`);
    check(tl.paid !== null && tl.paid >= tl.winnerMark, `${id} the pot is paid after the win is marked (${tl.winnerMark} <= ${tl.paid})`);
  }
  check(tl.winnerLine !== null, `${id} a winner line names winner and hand`);
  check(tl.paid !== null, `${id} the pot arrives (4.000)`);
  // No double animation: every card enters once; an open hand never closes again; a board card never leaves.
  // A card may have a hidden twin in its seat slot while it lies thrown on the felt (same moment, one visible):
  // a second deal is an entry at a later time, a double is two visible copies in one frame.
  const twice = Object.entries(rec.added).filter(([, ts]) => Math.max(...ts) - Math.min(...ts) > 80);
  check(twice.length === 0, `${id} no card enters the table a second time ${twice.map(([c, ts]) => `${c}@${ts.join('/')}`).join(' ')}`);
  let doubles = 0;
  for (const f of frames) { const seen = new Set(); for (const c of f.faces) { if (seen.has(c)) { doubles++; break; } seen.add(c); } }
  check(doubles === 0, `${id} no card is visible twice at once (${doubles} frames)`);
  let closed = 0, lost = 0, prevOpen = false, prevN = 0;
  for (const f of frames) {
    const open = f.faces.includes('3H') && f.faces.includes('KS');
    if (prevOpen && !open) closed++;
    prevOpen = prevOpen || open;
    const n = boardN(f);
    if (n < prevN) lost++;
    prevN = Math.max(prevN, n);
  }
  check(closed === 0, `${id} the opened hand never turns back or disappears (${closed} frames)`);
  check(lost === 0, `${id} no board card disappears and comes again (${lost} frames)`);
  const dealAnims = rec.anims.filter((a) => a.card && BOARD.includes(a.card));
  const perCard = {};
  for (const a of dealAnims) perCard[`${a.card}:${a.name}`] = (perCard[`${a.card}:${a.name}`] ?? 0) + 1;
  const doubled = Object.entries(perCard).filter(([, n]) => n > 1);
  check(doubled.length === 0, `${id} no card animation starts twice ${doubled.map(([k, n]) => `${k}x${n}`).join(' ')}`);
  check(tl.preActions === 0, `${id} no pre-actions are offered during the runout (${tl.preActions} frames)`);
  check(page.errors.length === 0, `${id} no page errors ${page.errors.slice(0, 2)}`);
  await page.context().close();
}
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall all-in runout checks passed');
process.exit(fails.length ? 1 : 0);
