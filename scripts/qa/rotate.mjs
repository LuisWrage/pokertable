/**
 * P0 regression: turning the phone must not change a decision.
 * Both directions: same amount, same decision point, no game action sent, no second socket, no re-deal animation;
 * after the confirm exactly one valid action with the chosen amount.
 */
import { launch, heroTurnScene, shot, settle } from './harness.mjs';

const fails = [];
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) fails.push(msg);
};

/** Watch for deal / flip motion of cards that are already on the table: sample hole-card opacity and transforms. */
async function dealMotion(page, ms = 900) {
  return page.evaluate(async (ms) => {
    const read = () =>
      [...document.querySelectorAll('[data-qa="hero-cards"] .m-hero-card, .pt-cards--hero .pt-hc, .m-opp-cards, .pt-cards--opp .pt-hc, [data-qa="board-card"]')].map((el) => {
        const cs = getComputedStyle(el);
        const flip = el.querySelector('.kyoto-pcard-flip');
        return { o: Number(cs.opacity), t: cs.transform, f: flip ? getComputedStyle(flip).transform : '' };
      });
    const start = performance.now();
    let minOpacity = 1;
    let flipped = false;
    let count = 0;
    while (performance.now() - start < ms) {
      for (const s of read()) {
        minOpacity = Math.min(minOpacity, s.o);
        // A deal flip passes through rotateY(90deg): matrix3d with a near-zero first entry.
        const m = /matrix3d\(([^,]+),/.exec(s.f);
        if (m && Math.abs(Number(m[1])) < 0.85) flipped = true;
        count += 1;
      }
      await new Promise((r) => requestAnimationFrame(r));
    }
    return { minOpacity, flipped, count };
  }, ms);
}

async function amountShown(page) {
  return page.evaluate(() => {
    const el = document.querySelector('[data-qa="raise-button-amount"], .kyoto-btn-raise .kyoto-btn-sub');
    return el ? el.textContent.trim() : null;
  });
}
const key = (room) => {
  const s = room.state();
  return `${s.handId}:${s.actionSeq}`;
};

const browser = await launch();
for (const [pw, ph] of [[393, 852], [402, 874]]) {
  // ---- portrait -> landscape: 2.5x = 70 ----
  {
    const { room, page } = await heroTurnScene(browser, { w: pw, h: ph });
    const k0 = key(room);
    await page.locator('[data-action="open-raise"]').tap();
    await page.waitForTimeout(450);
    const more = page.locator('[data-qa="raise-more"]');
    if (!(await page.locator('[data-preset="x2.5"]').isVisible())) await more.tap();
    await page.locator('[data-preset="x2.5"]').tap();
    await page.locator('.m-step[aria-label="Mehr"]').tap();
    await page.waitForTimeout(200);
    check((await amountShown(page)) === '70', `${pw}x${ph} portrait: 2.5x and Mehr show 70 (got ${await amountShown(page)})`);
    await shot(page, `rotate/${pw}x${ph}-a-portrait-70`);
    await page.setViewportSize({ width: ph, height: pw });
    const motion = await dealMotion(page);
    await settle(page, 300);
    check((await amountShown(page)) === '70', `${ph}x${pw} after rotation: still 70 (got ${await amountShown(page)})`);
    check(key(room) === k0, 'same decision point after rotation');
    check(room.actions().length === 0, `no game action sent by rotating (sent ${room.actions().length})`);
    check(room.wsCount === 1, `one socket only (${room.wsCount})`);
    check(motion.minOpacity > 0.95 && !motion.flipped, `no re-deal animation (min opacity ${motion.minOpacity.toFixed(2)}, flip ${motion.flipped}, samples ${motion.count})`);
    await shot(page, `rotate/${pw}x${ph}-b-landscape-70`);
    // Confirm on purpose: exactly one raise to 70.
    await page.locator('[data-qa="action-column"] .kyoto-btn-raise').tap();
    await page.waitForTimeout(400);
    const acts = room.actions();
    check(acts.length === 1 && acts[0].action === 'raise' && acts[0].amount === 70, `confirm sends exactly one raise 70 (${JSON.stringify(acts.map((a) => [a.action, a.amount]))})`);
    check(page.errors.length === 0, `no page errors ${page.errors.slice(0, 2)}`);
    await page.context().close();
  }
  // ---- landscape -> portrait: 3x = 75 ----
  {
    const { room, page } = await heroTurnScene(browser, { w: ph, h: pw });
    const k0 = key(room);
    const col3 = page.locator('[data-qa="action-column"] [data-preset="x3"]');
    if (!(await col3.isVisible().catch(() => false))) await page.locator('[data-qa="col-more"]').tap();
    await col3.tap();
    await page.waitForTimeout(200);
    check((await amountShown(page)) === '75', `${ph}x${pw} landscape: 3x shows 75 (got ${await amountShown(page)})`);
    await page.setViewportSize({ width: pw, height: ph });
    const motion = await dealMotion(page);
    await settle(page, 300);
    check(await page.locator('[data-qa="raise-drawer"]').isVisible(), 'amount drawer stays open after rotation');
    check((await amountShown(page)) === '75', `${pw}x${ph} after rotation: still 75 (got ${await amountShown(page)})`);
    check(key(room) === k0 && room.actions().length === 0 && room.wsCount === 1, 'same decision point, nothing sent, one socket');
    check(motion.minOpacity > 0.95 && !motion.flipped, `no re-deal animation (min opacity ${motion.minOpacity.toFixed(2)}, flip ${motion.flipped})`);
    await shot(page, `rotate/${pw}x${ph}-c-portrait-75`);
    await page.locator('.m-btn--raise').tap();
    await page.waitForTimeout(400);
    const acts = room.actions();
    check(acts.length === 1 && acts[0].action === 'raise' && acts[0].amount === 75, `confirm sends exactly one raise 75 (${JSON.stringify(acts.map((a) => [a.action, a.amount]))})`);
    await page.context().close();
  }
}

// ---- the page stalls between the two halves of a double tap: the second one still meets a drawer nobody has seen ----
{
  const { room, page } = await heroTurnScene(browser, { w: 393, h: 852 });
  const box = await page.locator('.m-btn--raise').boundingBox();
  await page.evaluate(() => addEventListener('click', () => setTimeout(() => {
    for (const end = performance.now() + 500; performance.now() < end;);
  }), { capture: true, once: true }));
  const tap = () => page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  const first = tap();
  await page.waitForTimeout(60);
  await Promise.all([first, tap()]);
  await page.waitForTimeout(500);
  check(room.actions().length === 0, `double tap on Raise in a page that stalls sends nothing (${JSON.stringify(room.actions().map((a) => [a.action, a.amount]))})`);
  // How long the drawer takes to appear depends on the machine: whoever sees it presses until it counts.
  for (let i = 0; i < 20 && room.actions().length === 0; i++) {
    await tap();
    await page.waitForTimeout(250);
  }
  check(room.actions().length === 1, `once the drawer stands a tap sends one raise (${room.actions().length})`);
  await page.context().close();
}

// ---- double tap on "Raise" opens the drawer and sends nothing ----
{
  const { room, page } = await heroTurnScene(browser, { w: 393, h: 852 });
  const btn = page.locator('.m-btn--raise');
  const box = await btn.boundingBox();
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(60);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(500);
  check(room.actions().length === 0, `double tap on Raise sends nothing (${room.actions().length})`);
  check(await page.locator('[data-qa="raise-drawer"]').isVisible(), 'double tap leaves the drawer open');
  // BB switch keeps the draft.
  await page.locator('[data-preset="x3"]').tap().catch(async () => {
    await page.locator('[data-qa="raise-more"]').tap();
    await page.locator('[data-preset="x3"]').tap();
  });
  const before = await amountShown(page);
  await page.locator('[data-qa="bb-toggle"]').tap();
  await page.waitForTimeout(200);
  const bbText = await amountShown(page);
  await page.locator('[data-qa="bb-toggle"]').tap();
  await page.waitForTimeout(200);
  check(before === '75' && (await amountShown(page)) === '75', `BB switch keeps the draft (75 -> ${bbText} -> ${await amountShown(page)})`);
  check(room.actions().length === 0, 'BB switch sends nothing');
  await page.context().close();
}

// ---- pre-action -> own turn: the queued action fires once, a tap at that moment hits no fresh button ----
{
  const { MockRoom, openPage, BASE, defaultPolicy } = await import('./harness.mjs');
  const room = await new MockRoom({ seats: 6 }).init();
  const page = await openPage(browser, { w: 393, h: 852 });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForSelector('[data-qa="portrait-table"]');
  await room.fill(0);
  await room.seatHero(0);
  await room.start();
  await settle(page, 1200);
  // Hero is on the button: opponents 3, 4, 5 act first. Queue "Check / Fold" while waiting.
  const pre = page.locator('.m-pre').first();
  await pre.tap();
  const box = await pre.boundingBox();
  await room.runTo(0, () => ['call']);
  // Tap where the pre-action button was, right as the turn arrives.
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(600);
  const acts = room.actions();
  check(acts.length === 1 && acts[0].action === 'fold', `queued Check / Fold fires exactly once (${JSON.stringify(acts.map((a) => a.action))})`);
  void defaultPolicy;
  await page.context().close();
}

// ---- rotating with the menu open: nothing sent, menu stays usable, page does not scroll ----
{
  const { room, page } = await heroTurnScene(browser, { w: 393, h: 852 });
  await page.locator('[data-qa="menu"]').first().tap();
  await page.waitForTimeout(400);
  const openBefore = await page.locator('[role="dialog"], .kyoto-drawer, .m-sheet').first().isVisible().catch(() => false);
  await page.setViewportSize({ width: 852, height: 393 });
  await settle(page, 500);
  await shot(page, 'rotate/menu-open-landscape');
  await page.setViewportSize({ width: 393, height: 852 });
  await settle(page, 500);
  await shot(page, 'rotate/menu-open-portrait');
  check(openBefore, 'menu opened before rotating');
  check(room.actions().length === 0 && room.wsCount === 1, 'rotation with open menu sends nothing, one socket');
  check(page.errors.length === 0, `no page errors with open menu ${page.errors.slice(0, 2)}`);
  await page.context().close();
}

// ---- rotating in the middle of the deal animation: cards land once, nothing is sent ----
{
  const { MockRoom, openPage, BASE } = await import('./harness.mjs');
  const room = await new MockRoom({ seats: 6 }).init();
  const page = await openPage(browser, { w: 393, h: 852 });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA235`);
  await page.waitForSelector('[data-qa="portrait-table"]');
  await room.fill(0);
  await room.seatHero(0);
  await room.start();
  await page.waitForTimeout(120);
  await page.setViewportSize({ width: 852, height: 393 });
  await page.waitForTimeout(150);
  await page.setViewportSize({ width: 393, height: 852 });
  await settle(page, 1400);
  const cards = await page.locator('[data-qa="hero-cards"] .m-hero-card').count();
  check(cards === 2, `two hole cards after rotating during the deal (${cards})`);
  check(room.actions().length === 0 && room.wsCount === 1, 'rotation during the deal sends nothing, one socket');
  check(page.errors.length === 0, `no page errors during deal rotation ${page.errors.slice(0, 2)}`);
  await shot(page, 'rotate/during-deal-portrait');
  await page.context().close();
}

// ---- rotating after the showdown: shown cards, late cards and a throw are not played a second time ----
{
  const { MockRoom, openPage, BASE } = await import('./harness.mjs');
  /** Highest distance (px) of anything on the felt from where it comes to rest, sampled per element while `change` runs. */
  const replay = async (page, change) => {
    const watching = page.evaluate(watch);
    await change();
    return watching;
  };
  const turn = (page) => () => page.setViewportSize({ width: 852, height: 393 });
  const watch = async () => {
    const seen = new Map();
    const t0 = performance.now();
    let props = 0;
    while (performance.now() - t0 < 1600) {
      for (const [name, sel] of [['shown', '.kyoto-throw-card'], ['late', '.kyoto-rabbit-card']]) {
        for (const el of document.querySelectorAll(sel)) {
          const cs = getComputedStyle(el);
          const m = new DOMMatrix(cs.transform);
          if (!seen.has(el)) seen.set(el, { name, list: [] });
          seen.get(el).list.push([m.e, m.f, Number(cs.opacity)]);
        }
      }
      props += [...document.querySelectorAll('.kyoto-tomato-prop')].filter((el) => el.style.opacity === '1').length;
      await new Promise((r) => requestAnimationFrame(r));
    }
    const moved = { shown: 0, late: 0 };
    for (const { name, list } of seen.values()) {
      const end = list.at(-1);
      for (const p of list) moved[name] = Math.max(moved[name], Math.hypot(p[0] - end[0], p[1] - end[1]), Math.abs(p[2] - end[2]) * 100);
    }
    return { cards: seen.size, moved, props };
  };
  const scene = async (deal) => {
    const room = await new MockRoom({ seats: 3, timings: { showdownHoldMs: 60000, showWindowMs: 60000 } }).init();
    const page = await openPage(browser, { w: 393, h: 852 });
    await room.attach(page);
    await page.goto(`${BASE}/room/CLUB-QA236`);
    await page.waitForSelector('[data-qa="portrait-table"]');
    await room.fill(0);
    await room.seatHero(0);
    await room.start();
    await deal(room);
    await settle(page, 5200);
    return { room, page };
  };
  const heroAct = (room, action) => {
    const st = room.state();
    return room.table.handleMessage(room.pageConnId, { type: 'game:action', handId: st.handId, actionSeq: st.actionSeq, action });
  };
  const throwAt = (room, id) => room.pageConns.get(room.pageConnId)
    .send(JSON.stringify({ type: 'table:tomatoThrown', id, fromSeatIndex: 1, targetSeatIndex: 2, thrownAt: Date.now() }));

  const shown = await scene(async (room) => {
    for (let i = 0; i < 12 && room.state().street !== 'showdown'; i++) {
      await room.runTo(0);
      if (room.state().activeSeatIndex === 0) await heroAct(room, room.state().currentHighBet > room.state().seats[0].currentBet ? 'call' : 'check');
    }
  });
  throwAt(shown.room, 'throw-1');
  await shown.page.waitForTimeout(700);
  const a = await replay(shown.page, turn(shown.page));
  check(a.cards > 0 && a.moved.shown < 1, `shown cards stay where they are (${a.cards} cards, moved ${a.moved.shown.toFixed(1)} px)`);
  check(a.props === 0, `a landed throw does not fly again (${a.props} frames)`);
  const b = await replay(shown.page, () => throwAt(shown.room, 'throw-2'));
  check(b.props > 5, `the next throw flies (${b.props} frames)`);
  await shot(shown.page, 'rotate/after-showdown-landscape');
  await shown.page.context().close();

  const late = await scene(async (room) => {
    await room.runTo(0);
    await heroAct(room, 'call');
    await room.runTo(0);
    room.patch = (st) => (st.board.length === 3 ? { ...st, rabbitHuntCards: ['2S', 'JC'] } : st);
  });
  late.room.resend();
  await settle(late.page, 1500);
  const c = await replay(late.page, turn(late.page));
  check(c.cards > 0 && c.moved.late < 1, `late cards stay where they are (${c.cards} cards, moved ${c.moved.late.toFixed(1)} px)`);
  check(late.page.errors.length === 0, `no page errors after the showdown ${late.page.errors.slice(0, 2)}`);
  await late.page.context().close();
}

await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall rotation checks passed');
process.exit(fails.length ? 1 : 0);
