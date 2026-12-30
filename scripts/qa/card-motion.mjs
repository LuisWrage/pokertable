/**
 * Every card that moves, frame by frame on a stepped clock (phone portrait and desktop).
 *   node scripts/qa/card-motion.mjs [WxH:seats,...]
 * One hand to the showdown (deal, flop, turn, an opponent's fold, tabled hands) and the next one, which is dealt at
 * once and folded by the hero. The page clock moves on by one display frame at a time, so the result never depends on the machine.
 *   - every card picture is requested before the first card is dealt, also when the link opens the room directly
 *   - a flight is one movement: it never slows down to a stop on the way, and no frame covers more than 14 % of it
 *   - a dealt card is solid on its way; it starts on its back and is seen turning before its face shows
 *   - a community card does not slide across the cards that already lie there, nor across a player's cards
 *   - the hand strength never names a card that still lies on its back
 *   - at the end of a hand the old cards fade out together, and the new ones are dealt after that, not through them
 */
import { launch, openPage, MockRoom, BASE, defaultPolicy } from './harness.mjs';

const runs = (process.argv[2] ?? '393x852:6,360x740:9,1366x768:6').split(',').map((s) => {
  const [size, seats] = s.split(':');
  const [w, h] = size.split('x').map(Number);
  return { w, h, seats: Number(seats ?? 6) };
});
const FRAME = 16;
const MAX_STEP = 0.14;
const fails = [];

/** Runs in the page: CSS animations and transitions ignore the page clock, so they are stepped by hand. */
const stepCss = (ms) => {
  for (const a of document.getAnimations()) {
    if (a.playState === 'finished') continue;
    a.pause();
    a.__t = a.__t === undefined ? 0 : a.__t + ms;
    if (a.__t >= a.effect.getComputedTiming().endTime) a.finish();
    else a.currentTime = a.__t;
  }
};

/** Runs in the page: every card on the table right now. */
const probe = () => {
  const ids = (window.__cardIds ??= new WeakMap());
  const cards = [];
  for (const el of document.querySelectorAll('.m-opp-card, .m-hero-card, .pt-hc, .kyoto-throw-card, [data-qa="board-card"]')) {
    if (!ids.has(el)) ids.set(el, (window.__cardN = (window.__cardN ?? 0) + 1));
    const r = el.getBoundingClientRect();
    let op = 1;
    for (let e = el; e && !e.classList.contains('kyoto-stage'); e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
    if (getComputedStyle(el).visibility === 'hidden') op = 0;
    const flip = el.querySelector('.kyoto-pcard-flip');
    const face = el.querySelector('img.kyoto-card:not(.kyoto-card-back)');
    const kind = el.matches('[data-qa="board-card"]') ? 'board' : el.matches('.m-hero-card, .pt-cards--hero .pt-hc') ? 'own' : el.matches('.kyoto-throw-card') ? 'shown' : 'opp';
    cards.push({
      id: ids.get(el), kind, x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height, op,
      // cosine of the turn: -1 lies on its back, 0 edge-on, 1 face up; null without a face
      cos: face && flip ? new DOMMatrixReadOnly(getComputedStyle(flip).transform).m11 : null,
    });
  }
  return { cards, text: document.querySelector('[data-qa="hand-readout"]')?.textContent ?? '' };
};

async function run(browser, { w, h, seats }) {
  const id = `${w}x${h} ${seats}-max`;
  const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${id} ${msg}`); if (!ok) fails.push(`${id} ${msg}`); };
  const room = await new MockRoom({ seats, frozen: false, timings: { showdownHoldMs: 9000 } }).init();
  const page = await openPage(browser, { w, h, dpr: 1, floppy: 'off' }); // he moves with the engine that is taken away below
  await page.addInitScript(() => { delete Element.prototype.animate; });
  const faces = new Set();
  page.on('request', (r) => { const m = /(?:4color|classic)\/(\w\w)\.svg/.exec(r.url()); if (m) faces.add(m[1]); });
  await page.clock.install({ time: Date.now() });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForFunction(() => !!document.querySelector('.kyoto-stage:not([data-bare])'), null, { timeout: 15000 });
  await room.fill(0);
  await room.seatHero(0);
  await page.waitForTimeout(500);
  check(faces.size === 52, `all card faces are loaded before the first deal (${faces.size} of 52)`);
  await page.clock.pauseAt(Date.now() + 3000);
  await page.clock.runFor(600);

  const film = async (frames) => {
    await new Promise((r) => setTimeout(r, 80)); // the snapshot arrives over a socket
    const out = [];
    for (let i = 0; i < frames; i++) {
      await page.clock.runFor(FRAME);
      await page.evaluate(stepCss, FRAME);
      out.push(await page.evaluate(probe));
    }
    return out;
  };
  const skip = async (ms) => { for (let t = 0; t < ms; t += 80) { await page.clock.runFor(80); await page.evaluate(stepCss, 80); } };
  const press = async (action) => { await page.locator(`[data-action="${action}"]`).first().click(); await new Promise((r) => setTimeout(r, 80)); };

  /** The way of every card in a scene: only frames in which it is drawn. */
  const waysOf = (frames) => {
    const m = new Map();
    frames.forEach((f, k) => { for (const c of f.cards) if (c.op > 0.01) (m.get(c.id) ?? m.set(c.id, []).get(c.id)).push({ ...c, k }); });
    return [...m.values()];
  };
  /** One movement, no leap. Cards that hardly move (lift, tilt) are not flights. */
  const smooth = (tag, frames, atLeast) => {
    const flights = [];
    for (const way of waysOf(frames)) {
      const steps = way.slice(1).map((p, i) => Math.hypot(p.x - way[i].x, p.y - way[i].y));
      const total = steps.reduce((a, b) => a + b, 0);
      if (total < w * 0.025) continue;
      const peak = Math.max(...steps);
      let gone = 0;
      let moving = false;
      let slowest = 1;
      for (const s of steps) {
        gone += s;
        if (s > peak * 0.35) moving = true;
        if (moving && gone < total * 0.8) slowest = Math.min(slowest, s / peak);
      }
      flights.push({ kind: way[0].kind, slowest, leap: peak / total });
    }
    check(flights.length >= atLeast, `${tag}: ${flights.length} cards move`);
    const stop = Math.min(...flights.map((f) => f.slowest));
    check(stop > 0.15, `${tag}: no card stops on its way (slowest moment ${Math.round(stop * 100)} % of its top speed)`);
    const leap = Math.max(...flights.map((f) => f.leap));
    check(leap <= MAX_STEP, `${tag}: no card leaps (largest step ${Math.round(leap * 100)} % of its way)`);
  };
  const solid = (tag, frames, kinds) => {
    let worst = 0;
    for (const way of waysOf(frames)) if (kinds.includes(way[0].kind)) worst = Math.max(worst, way.filter((p) => p.op < 0.99).length);
    check(worst <= 6, `${tag}: cards are solid on their way (${worst} faded frames)`);
  };
  const turns = (tag, frames, kinds, atLeast) => {
    const seen = [];
    for (const way of waysOf(frames)) {
      if (!kinds.includes(way[0].kind) || !way.some((p) => p.cos !== null && p.cos > 0.99)) continue;
      const from = way.find((p) => p.cos !== null);
      if (from.cos > 0.99) continue; // has been lying face up all along
      seen.push({ back: from.cos < -0.9, frames: way.filter((p) => p.cos !== null && p.cos > -0.985 && p.cos < 0).length });
    }
    check(seen.length >= atLeast, `${tag}: ${seen.length} cards turn over`);
    check(seen.every((s) => s.back), `${tag}: every turn starts on the back`);
    const least = Math.min(...seen.map((s) => s.frames));
    check(least >= 4, `${tag}: the back is seen turning (${least} frames up to the edge)`);
  };
  /** The hand strength changes only when every own and board card shows its face. */
  const reads = (tag, frames) => {
    const early = frames.findIndex((f, i) => f.text && f.text !== (frames[i - 1]?.text ?? '') && f.cards.some((c) => (c.kind === 'own' || c.kind === 'board') && (c.op < 0.5 || (c.cos !== null && c.cos < 0.05))) && i > 0);
    check(early < 0, `${tag}: the hand strength waits for the cards (${early < 0 ? 'yes' : `early in frame ${early}`})`);
  };
  const across = (tag, frames) => {
    let worst = 0;
    for (const f of frames) {
      const board = f.cards.filter((c) => c.kind === 'board');
      const lying = [...board.filter((c) => c.cos > 0.9), ...f.cards.filter((c) => c.kind === 'opp' && c.op > 0.9)];
      for (const a of board.filter((c) => c.op > 0.3 && c.cos < 0)) for (const b of lying) {
        const ox = Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2);
        const oy = Math.min(a.y + a.h / 2, b.y + b.h / 2) - Math.max(a.y - a.h / 2, b.y - b.h / 2);
        if (ox > 0 && oy > 0) worst = Math.max(worst, (ox * oy) / (b.w * b.h));
      }
    }
    check(worst < 0.15, `${tag}: new cards do not slide across lying ones (cover ${Math.round(worst * 100)} %)`);
  };

  // ---- 1. deal ----
  await room.start();
  const deal = await film(74);
  smooth('deal', deal, seats * 2);
  solid('deal', deal, ['own', 'opp']);
  turns('deal', deal, ['own'], 2);
  reads('deal', deal);

  // ---- 2. flop, turn ----
  await room.runTo(0, defaultPolicy);
  await skip(1600);
  await press('call');
  await room.runTo(0, defaultPolicy);
  const flop = await film(120);
  smooth('flop', flop, 3);
  solid('flop', flop, ['board']);
  turns('flop', flop, ['board'], 3);
  across('flop', flop);
  reads('flop', flop);
  await skip(600);
  await press('check');
  await room.runTo(0, defaultPolicy);
  const turn = await film(60);
  turns('turn', turn, ['board'], 1);
  across('turn', turn);
  reads('turn', turn);

  // ---- 3. an opponent folds ----
  await skip(600);
  await press('check');
  const folder = room.state().activeSeatIndex;
  await room.npcAct(folder, 'fold');
  const muck = await film(40);
  if (w < 1000) smooth('fold of an opponent', muck, 1);

  // ---- 4. showdown ----
  await room.runTo(0, defaultPolicy);
  await skip(1600);
  await press('check');
  await room.runTo(-1, defaultPolicy);
  const before = room.state().handId;
  const show = await film(90);
  smooth('showdown', show, 2);
  turns('showdown', show, w < 1000 ? ['opp'] : ['shown'], (seats - 2) * 2);

  // ---- 5. the server clears the table and deals the next hand in one snapshot; the hero folds it ----
  check(room.state().handId === before, 'showdown: filmed before the next hand');
  const old = new Set(show.at(-1).cards.map((c) => c.id));
  for (let i = 0; i < 240 && room.state().handId === before; i++) await new Promise((r) => setTimeout(r, 50));
  const next = await film(96);
  const fading = next.filter((f) => f.cards.some((c) => c.kind === 'board' && c.op > 0.02 && c.op < 0.98)).length;
  check(fading >= 6, `next hand: the board fades out (${fading} frames)`);
  const oldGone = next.findLastIndex((f) => f.cards.some((c) => old.has(c.id) && c.op > 0.25));
  const newSeen = next.findIndex((f) => f.cards.some((c) => !old.has(c.id) && c.op > 0.25));
  check(oldGone >= 0 && newSeen > oldGone, `next hand: dealt after the old cards have left (old until frame ${oldGone}, new from frame ${newSeen})`);
  smooth('next hand', next.slice(newSeen), seats * 2);
  reads('next hand', next);
  await room.runTo(0, defaultPolicy);
  await skip(1600);
  if (w < 1000) {
    await press('fold');
    smooth('own fold', await film(46), 2);
  }
  check(page.errors.length === 0, `no page errors ${page.errors.slice(0, 2).join(' | ')}`);
  await page.context().close();
}

const browser = await launch();
await Promise.all(runs.map((r) => run(browser, r).catch((e) => { fails.push(`${r.w}x${r.h} ${e.message}`); console.log(`FAIL ${r.w}x${r.h} ${e.message}`); })));
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED\n${fails.join('\n')}` : '\nall ok');
process.exit(fails.length ? 1 : 0);
