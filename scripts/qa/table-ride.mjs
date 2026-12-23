/**
 * "Nächster Tisch": the ride from one public table to the next (src/room/tableRide.ts).
 * Floor and tables stay edge to edge in every frame, the ride waits for a slow table, ends in an explanation when
 * there is no answer, can be left with the back button, and only fades with "Weniger Bewegung".
 *   node scripts/qa/table-ride.mjs [WxH,...]
 */
import { BASE, MockRoom, launch, openPage, settle, shot } from './harness.mjs';

const sizes = (process.argv[2] ?? '393x852,852x393,1366x768').split(',');
const A = 'CASUAL-QA2B0001';
const B = 'CASUAL-B2B2C3D4';
const fails = [];
const check = (ok, id, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${id} ${msg}`);
  if (!ok) fails.push(`${id} ${msg}`);
};
const publicRoom = async (roomCode) => {
  const room = await new MockRoom({ roomCode, frozen: false, timings: { botThinkMs: 60_000, botArrivalMs: 60, autoStartDelayMs: 600 } }).init();
  await room.table.connect('watcher', {});
  return room;
};

/** Sits at table A as a watcher; table B answers after `delay` ms, or never. */
async function atTableA(browser, { w, h, delay = 0, reducedMotion }) {
  const page = await openPage(browser, { w, h, reducedMotion });
  const [a, b] = [await publicRoom(A), await publicRoom(B)];
  await a.attach(page);
  await page.route('**/api/match/watch', (r) => r.fulfill({ json: { roomCode: r.request().postDataJSON().exclude === A ? B : A } }));
  await page.goto(`${BASE}/`);
  await page.locator('[data-qa="casual-public"]').click();
  await page.locator('[data-qa="next-table"]').waitFor();
  await settle(page, 1200);
  if (delay === Infinity) await page.routeWebSocket(/\/parties\/main\//, () => undefined);
  else {
    const { connect } = b.table;
    b.table.connect = (...args) => new Promise((done) => setTimeout(done, delay)).then(() => connect.apply(b.table, args));
    await b.attach(page);
  }
  /** Per frame: left edges of all floors in the window, in window widths. */
  await page.evaluate(() => {
    window.rideFrames = [];
    const look = () => {
      if (document.querySelector('.table-ride')) {
        const floors = [...document.querySelectorAll('.kyoto-viewport--live, .m-floor')].map((f) => f.getBoundingClientRect().left / innerWidth);
        window.rideFrames.push(floors);
      }
      requestAnimationFrame(look);
    };
    look();
  });
  return { page, ride: page.locator('[data-qa="table-ride"]'), close: () => page.context().close().then(() => { a.table.dispose(); b.table.dispose(); }) };
}

async function run(id, options, steps) {
  const scene = await atTableA(browser, options);
  try {
    await steps(scene);
    const errors = scene.page.errors.filter((e) => !/WebSocket|ERR_ABORTED|favicon|502/.test(e));
    check(errors.length === 0, id, `no page errors ${errors.join(' | ')}`);
  } catch (e) {
    check(false, id, `threw: ${String(e).split('\n')[0]}`);
  } finally {
    await scene.close();
  }
}

const browser = await launch();
try {
  await Promise.all(sizes.map(async (size) => {
    const [w, h] = size.split('x').map(Number);
    for (const delay of [0, 1500]) {
      const id = `${size} answer after ${delay}ms`;
      await run(id, { w, h, delay }, async ({ page, ride }) => {
        await page.locator('[data-qa="next-table"]').click();
        await page.waitForTimeout(700);
        await shot(page, `table-ride/${size}-${delay}`);
        await page.locator('.table-ride-status', { hasText: 'am Tisch' }).waitFor({ timeout: 5000 });
        check(!(await page.locator('[data-qa="table-gate"]').count()), id, 'no loading text on the way');
        await ride.waitFor({ state: 'detached', timeout: 8000 });
        const frames = await page.evaluate(() => window.rideFrames);
        // A floor is one window wide: the window is covered when one floor starts at its left edge or before and the next one follows.
        const gap = (floors) => {
          let edge = 0;
          for (const left of [...floors].sort((x, y) => x - y)) if (left <= edge + 0.004) edge = Math.max(edge, left + 1);
          return 1 - edge;
        };
        const worst = Math.max(...frames.map(gap));
        check(frames.length > 5 && worst < 0.01, id, `floor without a gap in ${frames.length} frames (worst ${worst.toFixed(3)})`);
        check(frames.some((f) => f.some((x) => x < -0.05 && x > -0.95)), id, 'the tables move');
        check(await page.locator('.table-ride-lane').count() === 0, id, 'nothing of the ride stays behind');
        const left = await page.locator('.kyoto-viewport--live, .m-table-zone').first().evaluate((el) => el.getBoundingClientRect().left);
        check(Math.abs(left) < 1, id, 'the new table stands in its place');
        await page.evaluate(() => localStorage.setItem('pokerclub:name', 'Pia'));
        await page.locator('[data-qa="casual-play"]').click();
        await page.locator('.kyoto-seat.is-hero').first().waitFor({ timeout: 6000 });
        check(true, id, 'sitting down works after the ride');
      });
    }
  }));

  const [w, h] = sizes[0].split('x').map(Number);
  await Promise.all([
    run('no answer', { w, h, delay: Infinity }, async ({ page, ride }) => {
      await page.locator('[data-qa="next-table"]').click();
      await ride.waitFor();
      await ride.waitFor({ state: 'detached', timeout: 12_000 });
      await page.locator('[data-qa="gate-lobby"]').click();
      await page.locator('[data-qa="casual-public"]').waitFor();
      check(true, 'no answer', 'the ride ends at the message with the way to the lobby');
    }),
    run('back button', { w, h, delay: Infinity }, async ({ page, ride }) => {
      await page.locator('[data-qa="next-table"]').click();
      await ride.waitFor();
      await page.waitForTimeout(300);
      await page.goBack();
      await ride.waitFor({ state: 'detached', timeout: 1000 });
      check(page.url().endsWith(A), 'back button', 'ends the ride at once');
    }),
    run('reduced motion', { w, h, reducedMotion: 'reduce' }, async ({ page, ride }) => {
      await page.locator('[data-qa="next-table"]').click();
      await ride.waitFor();
      await ride.waitFor({ state: 'detached', timeout: 6000 });
      const frames = await page.evaluate(() => window.rideFrames);
      check(frames.every((f) => f.every((x) => x === 0)), 'reduced motion', `nothing moves in ${frames.length} frames`);
      check(await page.locator('[data-qa="next-table"]').isEnabled(), 'reduced motion', 'the new table is there');
    }),
  ]);
} finally {
  await browser.close();
}
console.log(fails.length ? `\n${fails.length} FAILED\n${fails.join('\n')}` : '\nall table ride checks passed');
process.exit(fails.length ? 1 : 0);
