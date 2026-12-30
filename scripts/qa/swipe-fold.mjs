/**
 * Swipe-up-to-fold on the hero's cards through the real event path (CDP touch events -> pointer events), with the
 * page's own game:action messages counted on the socket.
 *   node scripts/qa/swipe-fold.mjs [WxH]
 */
import { launch, heroTurnScene, settle, shot } from './harness.mjs';

const [w, h] = (process.argv[2] ?? '393x852').split('x').map(Number);
const fails = [];
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) fails.push(msg);
};
const browser = await launch();
const folds = (room) => room.actions().filter((a) => a.action === 'fold').length;
const hostConn = (room) => `npc-${room.state().seats.find((s) => s && s.isHost).seatIndex}`;

async function scene(opts = {}) {
  const { room, page } = await heroTurnScene(browser, { w, h, dpr: 2, ...opts });
  const cdp = await page.context().newCDPSession(page);
  const box = await page.locator('[data-qa="hero-cards"] .m-hero-card').first().boundingBox();
  const x = Math.round(box.x + box.width / 2);
  const y0 = Math.round(box.y + box.height / 2);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  const down = () => touch('touchStart', [{ x, y: y0, id: 1 }]);
  const moveTo = async (dy) => {
    for (let k = 1; k <= 6; k++) {
      await touch('touchMove', [{ x, y: y0 + Math.round((dy * k) / 6), id: 1 }]);
      await page.waitForTimeout(16);
    }
  };
  /** Moves reach the page with its next picture: two pictures later they are on the screen, however slow the computer is. */
  const drawn = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  const up = () => touch('touchEnd', []);
  return { room, page, cdp, x, y0, touch, down, moveTo, drawn, up };
}
// The same hand arrives again with a changed state (see MockRoom.resend).
async function resync(s) {
  check(s.room.resend(), 'the page received a changed table state');
  await settle(s.page, 500);
}
const lit = (page) => page.locator('[data-qa="hero-cards"].is-tap-lit').count();
const armed = (page) => page.locator('[data-qa="hero-cards"].is-armed').count();
const dragging = (page) => page.locator('[data-qa="hero-cards"].is-dragging').count();
const offsetY = (page) => page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('[data-qa="hero-cards"]')).transform).m42);

// The fold never arrives (dead connection): the cards come back instead of lying around, and a second try works.
{
  const s = await scene();
  const server = s.room.table.handleRaw;
  s.room.table.handleRaw = async () => {};
  await s.down();
  await s.moveTo(-65);
  await s.up();
  await settle(s.page, 300);
  check((await offsetY(s.page)) < -40, `the cards wait where they were let go (${(await offsetY(s.page)).toFixed(0)} px)`);
  await settle(s.page, 2200);
  check(Math.abs(await offsetY(s.page)) < 1.5, `an unanswered fold gives the cards back (${(await offsetY(s.page)).toFixed(1)} px)`);
  s.room.table.handleRaw = server;
  await s.down();
  await s.moveTo(-65);
  await s.up();
  await settle(s.page, 900);
  check(s.room.state().seats[0].status === 'folded', 'the next swipe folds');
  await s.page.context().close();
}
// The same with the mouse on the wide table.
{
  const { room, page } = await heroTurnScene(browser, { w: 1440, h: 900, touch: false });
  page.setDefaultTimeout(5000);
  const pair = page.locator('.pt-cards--hero .pt-hc').first();
  const at = async () => { const b = await pair.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const rest = await at();
  const drag = async () => {
    await page.mouse.move(rest.x, rest.y);
    await page.mouse.down();
    await page.mouse.move(720, 400, { steps: 8 });
    await page.mouse.up();
  };
  const server = room.table.handleRaw;
  room.table.handleRaw = async () => {};
  await drag();
  await settle(page, 300);
  check(Math.abs((await at()).y - rest.y) > 60, 'wide table: the cards wait where they were let go');
  await settle(page, 2200);
  check(Math.abs((await at()).y - rest.y) < 2, `wide table: an unanswered fold gives the cards back (${((await at()).y - rest.y).toFixed(1)} px)`);
  room.table.handleRaw = server;
  await drag();
  await settle(page, 900);
  check(room.state().seats[0].status === 'folded', 'wide table: the next drag folds');
  await page.context().close();
}

// 47 px: no fold. 48 and 65 px with a real release: exactly one.
for (const [dy, want] of [[-47, 0], [-48, 1], [-65, 1]]) {
  const s = await scene();
  await s.down();
  await s.moveTo(dy);
  await s.drawn();
  if (dy === -65) await shot(s.page, `swipe/${w}x${h}-armed`);
  const wasArmed = await armed(s.page);
  await s.up();
  await settle(s.page, 900);
  check(folds(s.room) === want, `${-dy}px up + release sends ${want} fold (got ${folds(s.room)}, all actions ${s.room.actions().length})`);
  check(wasArmed === want, `${-dy}px: "Loslassen zum Folden" ${want ? 'armed' : 'not armed'}`);
  check(s.room.actions().length === want, `${-dy}px: no other game action`);
  check(s.page.errors.length === 0, `${-dy}px: no page errors ${s.page.errors.join(' | ')}`);
  await s.page.context().close();
}

// 65 px + system cancel
{
  const s = await scene();
  await s.down();
  await s.moveTo(-65);
  await s.touch('touchCancel', []);
  await settle(s.page, 700);
  check(folds(s.room) === 0 && s.room.actions().length === 0, `65px + cancel sends nothing (${s.room.actions().length})`);
  check((await lit(s.page)) === 0, 'no tap highlight after a cancel');
  check((await armed(s.page)) === 0 && (await dragging(s.page)) === 0, 'armed / dragging are reset after a cancel');
  check(Math.abs(await offsetY(s.page)) < 1.5, `cards are back in place after a cancel (${await offsetY(s.page)})`);
  // the next clean swipe still works exactly once
  await s.down();
  await s.moveTo(-65);
  await s.up();
  await settle(s.page, 800);
  check(folds(s.room) === 1 && s.room.actions().length === 1, `a clean swipe after the cancel folds once (${folds(s.room)})`);
  await s.page.context().close();
}

// still press (no move) + cancel: no highlight; short tap: highlight, no action
{
  const s = await scene();
  await s.down();
  await s.page.waitForTimeout(60);
  await s.touch('touchCancel', []);
  await settle(s.page, 300);
  check((await lit(s.page)) === 0, 'a cancelled still press is no tap');
  await s.down();
  await s.page.waitForTimeout(60);
  await s.up();
  await settle(s.page, 300);
  check((await lit(s.page)) === 1 && s.room.actions().length === 0, 'a real tap lights the hand and sends nothing');
  await s.page.context().close();
}

// 65 px, then rotation, then release
{
  const s = await scene();
  await s.down();
  await s.moveTo(-65);
  await s.page.setViewportSize({ width: h, height: w });
  await settle(s.page, 700);
  await s.up();
  await settle(s.page, 700);
  check(s.room.actions().length === 0, `65px + rotation + release sends nothing (${s.room.actions().length})`);
  await s.page.context().close();
}

// 65 px, then pause, then release
{
  const s = await scene();
  await s.down();
  await s.moveTo(-65);
  await s.room.table.handleMessage(hostConn(s.room), { type: 'admin:pause', paused: true });
  await settle(s.page, 500);
  check(s.room.state().isPaused === true, 'table is paused');
  await s.up();
  await settle(s.page, 700);
  check(s.room.actions().length === 0, `65px + pause + release sends nothing (${s.room.actions().length})`);
  check((await dragging(s.page)) === 0, 'gesture closed by the pause');
  await s.page.context().close();
}

// 65 px, then a new decision point (the turn key changes under the finger), then release
{
  const s = await scene();
  await s.down();
  await s.moveTo(-65);
  s.room.patch = (st) => ({ ...st, actionSeq: st.actionSeq + 1 });
  await resync(s);
  check((await s.page.locator('[data-action="fold"]').count()) > 0, 'hero is still on the clock in the new decision point');
  await s.up();
  await settle(s.page, 700);
  check(s.room.actions().length === 0, `65px + new turn + release sends nothing (${s.room.actions().length})`);
  await s.page.context().close();
}

// 65 px, then the turn passes on (server folds the hero by timeout is not needed: the hero's turn simply ends)
{
  const s = await scene();
  await s.down();
  await s.moveTo(-65);
  s.room.patch = (st) => ({ ...st, activeSeatIndex: 1 });
  await resync(s);
  // The buttons leave with a movement; a slow computer needs more than half a second for it.
  await s.page.locator('[data-action="fold"]').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  check((await s.page.locator('[data-action="fold"]').count()) === 0, 'hero is no longer on the clock');
  await s.up();
  await settle(s.page, 700);
  check(s.room.actions().length === 0, `65px + turn passed on + release sends nothing (${s.room.actions().length})`);
  await s.page.context().close();
}

// a second finger neither takes over nor folds
{
  const s = await scene();
  await s.down();
  await s.page.waitForTimeout(40);
  // finger 2 lands on the cards and swipes up 65px while finger 1 rests, then lifts
  await s.touch('touchStart', [{ x: s.x, y: s.y0, id: 1 }, { x: s.x + 20, y: s.y0 + 10, id: 2 }]);
  for (let k = 1; k <= 6; k++) await s.touch('touchMove', [{ x: s.x, y: s.y0, id: 1 }, { x: s.x + 20, y: s.y0 + 10 - Math.round((65 * k) / 6), id: 2 }]);
  await s.touch('touchEnd', [{ x: s.x, y: s.y0, id: 1 }]);
  await settle(s.page, 500);
  check(s.room.actions().length === 0, `a foreign finger swiping 65px sends nothing (${s.room.actions().length})`);
  check(Math.abs(await offsetY(s.page)) < 1.5, 'the cards did not follow the foreign finger');
  await s.up();
  await settle(s.page, 500);
  check(s.room.actions().length === 0, 'lifting the first finger without a swipe sends nothing');
  await s.page.context().close();
}

// capture lost before the release
{
  const s = await scene();
  await s.page.evaluate(() => {
    const el = document.querySelector('[data-qa="hero-cards"]');
    el.addEventListener('pointerdown', (e) => { window.__pid = e.pointerId; }, true);
    window.__lost = 0;
    el.addEventListener('lostpointercapture', () => { window.__lost += 1; });
  });
  await s.down();
  await s.moveTo(-65);
  await s.page.evaluate(() => document.querySelector('[data-qa="hero-cards"]').releasePointerCapture(window.__pid));
  await settle(s.page, 300);
  await s.up();
  await settle(s.page, 700);
  check((await s.page.evaluate(() => window.__lost)) >= 1, 'lostpointercapture fired');
  check(s.room.actions().length === 0, `65px + capture lost + release sends nothing (${s.room.actions().length})`);
  await s.page.context().close();
}

// regular swipe: the capture loss that follows a real release does not fire twice
{
  const s = await scene();
  await s.down();
  await s.moveTo(-80);
  await s.up();
  await settle(s.page, 1200);
  check(s.room.actions().length === 1 && folds(s.room) === 1, `one swipe = exactly one fold on the socket (${s.room.actions().length})`);
  check(s.room.state().seats[0].status === 'folded', 'hero is folded on the server');
  await s.page.context().close();
}

// the normal Fold button
{
  const s = await scene();
  await s.page.locator('[data-action="fold"]').first().tap();
  await settle(s.page, 800);
  check(s.room.actions().length === 1 && folds(s.room) === 1, `Fold button sends exactly one fold (${s.room.actions().length})`);
  await s.page.context().close();
}

await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall swipe-fold checks passed');
process.exit(fails.length ? 1 : 0);
