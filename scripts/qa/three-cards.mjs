/**
 * Three-card rule in the browser: the dealer's buttons, laying one card down, the change to the pair, the time that
 * runs out, and a table without the rule.
 *   node scripts/qa/three-cards.mjs [WxH,...]
 */
import { launch, openPage, MockRoom, BASE, riggedDeck, measure, settle, shot } from './harness.mjs';
import { mockSocial } from './social-mock.mjs';

const sizes = (process.argv[2] ?? '393x702,1366x768').split(',').map((s) => s.split('x').map(Number));
const fails = [];
const HERO = ['AD', '7S', 'AS'];
const deck = () => riggedDeck([['AC', 'QD', '2H'], ['8H', '8C', 'KD'], ['KS', 'TD', '3C'], HERO], ['KH', '9C', '4D', '2S', 'JC']);
const browser = await launch();

async function open(w, h, room = {}) {
  const r = await new MockRoom({ seats: 4, three: true, decks: [deck()], ...room }).init();
  const page = await openPage(browser, { w, h });
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
  await mockSocial(page, { profile: () => ({ here: { hands: 3, won: 1 } }) });
  await r.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForSelector('.kyoto-stage:not([data-bare])', { timeout: 15000 });
  await r.fill(0);
  await r.seatHero(0);
  await r.start();
  return { r, page };
}

await Promise.all(sizes.map(async ([w, h]) => {
  const name = `${w}x${h}`;
  const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${text}`); if (!ok) fails.push(`${name} ${text}`); };
  const press = (page, sel) => (w <= 1024 ? page.locator(sel).tap({ timeout: 5000 }) : page.locator(sel).click({ timeout: 5000 }));
  const holeAt = (r, i) => r.table.debugServerState().seats[i].serverHoleCards;

  const { r, page } = await open(w, h, { timings: { dealChoiceMs: 20_000, discardMs: 20_000 } });
  await page.waitForSelector('[data-qa="deal-choice"]');
  await settle(page, 400);
  // The small mouse controls in the corners are checked elsewhere.
  const clear = await measure(page, w > 1024 ? { minTarget: 0, hudTargets: false } : {});
  check(clear.problems.length === 0, `choice stands clear: ${clear.problems.join(' | ')}`);
  await press(page, '[data-qa="deal-3"]');
  await page.waitForSelector('[data-qa="lay-down"]:enabled');
  await settle(page, 300);
  check((await page.locator('[data-qa="lay-down"]').count()) === 3, 'three own cards');
  const seats = await page.evaluate(() => [...document.querySelectorAll('[data-qa="lay-down"]')].map((el) => {
    const b = el.getBoundingClientRect();
    return b.left + b.width / 2;
  }));
  // The card in front takes half of what they share: each one keeps a strip as wide as the step.
  const strip = Math.min(seats[1] - seats[0], seats[2] - seats[1]);
  check(strip >= (w <= 1024 ? 43 : 30), `every card can be tapped (${strip.toFixed(0)} px)`);
  const hidden = await page.evaluate(() => {
    const puck = document.querySelector('[data-qa="dealer-puck"]')?.getBoundingClientRect();
    if (!puck) return null;
    return [...document.querySelectorAll('.three-card, [data-qa="pot"], [data-qa="bet"]')].filter((el) => {
      const b = el.getBoundingClientRect();
      return Math.min(puck.right, b.right) - Math.max(puck.left, b.left) > 1 && Math.min(puck.bottom, b.bottom) - Math.max(puck.top, b.top) > 1;
    }).map((el) => el.className);
  });
  check(hidden?.length === 0, `the dealer puck stays in view (${hidden})`);
  for (const [i, stool] of (await page.locator('[data-qa="seat"]:not(.is-hero)').all()).entries()) {
    await stool.evaluate((el) => el.click());
    await page.waitForSelector('[data-qa="player-window"].is-placed');
    await settle(page, 300);
    const covered = await page.evaluate(() => {
      const a = document.querySelector('[data-qa="player-window"]').getBoundingClientRect();
      return [...document.querySelectorAll('.three-card')].filter((el) => {
        const b = el.getBoundingClientRect();
        return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
      }).length;
    });
    check(covered === 0, `the window of player ${i + 1} leaves the three cards free`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-qa="player-window"]', { state: 'detached' });
  }
  await shot(page, `three-cards-${name}`);
  // Where each card is painted, frame by frame, through the change from three cards to the pair.
  const recorded = page.evaluate(() => new Promise((done) => {
    const out = [];
    const t0 = performance.now();
    const at = (alt) => {
      const img = [...document.querySelectorAll(`.three-card img[alt="${alt}"], [data-qa="hero-cards"] img[alt="${alt}"], .pt-cards--hero img[alt="${alt}"]`)].at(-1);
      const b = img?.getBoundingClientRect();
      return b ? { x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width } : null;
    };
    const step = () => {
      out.push({ t: performance.now() - t0, pair: !document.querySelector('.three-cards'), a: at('Karo Ass') ?? at('Ass Karo'), alt: [...document.querySelectorAll('.three-card img[alt]:not([alt=""])')].map((i) => i.alt) });
      if (performance.now() - t0 < 1500) requestAnimationFrame(step);
      else done(out);
    };
    step();
  }));
  // The second card is covered on its right side by the third one.
  const second = await page.locator('[data-qa="lay-down"]').nth(1).boundingBox();
  const spot = [second.x + 12, second.y + second.height / 2];
  if (w <= 1024) await page.touchscreen.tap(...spot);
  else {
    await page.mouse.click(...spot);
    await page.mouse.move(5, h / 2); // the pair under a mouse lifts a little
  }
  const path = await recorded;
  const seen = path.filter((p) => p.a);
  check(seen.length > 10 && seen.length === path.length, `own card is painted in every frame (${seen.length}/${path.length}, ${path[0].alt.join()})`);
  const change = path.findIndex((p) => p.pair);
  const jump = change > 0 && path[change].a && path[change - 1].a ? Math.hypot(path[change].a.x - path[change - 1].a.x, path[change].a.y - path[change - 1].a.y) : 99;
  check(jump < 3, `the pair takes over without a jump (${jump.toFixed(1)} px${jump < 3 ? '' : ` ${JSON.stringify(path.slice(change - 2, change + 3).map((p) => p.a))}`})`);
  check(JSON.stringify(holeAt(r, 0)) === JSON.stringify(['AD', 'AS']), 'the tapped card is gone');
  check(r.sent.filter((m) => m.type === 'game:discard').length === 1, 'one message for one tap');
  for (const i of [1, 2, 3]) await r.table.handleMessage(`npc-${i}`, { type: 'game:discard', handId: r.state().handId, cardIndex: 2 });
  await r.runTo(0);
  await page.waitForSelector('[data-action="fold"]', { timeout: 4000 }).catch(() => {});
  check((await page.locator('[data-action="fold"]').count()) > 0, 'then the betting is the usual one');
  // Accounts are not part of this check: their addresses answer 404 here.
  const errors = page.errors.filter((e) => !e.includes('404'));
  check(errors.length === 0, `no page error ${errors.join(' | ')}`);
  await page.context().close();

  // Nobody answers: two cards. Nobody lays down: the weakest card goes.
  const slow = await open(w, h, { timings: { dealChoiceMs: 700, discardMs: 1800 } });
  await slow.page.waitForSelector('[data-qa="deal-choice"]');
  await settle(slow.page, 1500);
  check((await slow.page.locator('[data-qa="deal-choice"], [data-qa="three-cards"]').count()) === 0 && holeAt(slow.r, 0).length === 2, 'no answer deals two cards');
  await slow.page.context().close();
  const late = await open(w, h, { timings: { dealChoiceMs: 20_000, discardMs: 1800 } });
  await press(late.page, '[data-qa="deal-3"]');
  await settle(late.page, 3000);
  check((await late.page.locator('[data-qa="three-cards"]').count()) === 0 && holeAt(late.r, 0).join() === 'AD,AS', 'time up: the weakest card goes');
  await late.page.context().close();

  const plain = await open(w, h, { three: false, decks: [] });
  await settle(plain.page, 600);
  check((await plain.page.locator('[data-qa="deal-choice"]').count()) === 0 && plain.r.state().street === 'preflop', 'without the rule nobody is asked');
  await plain.page.context().close();
}));
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall three-card checks passed');
process.exit(fails.length ? 1 : 0);
