/**
 * "Nächster Tisch": the table is swiped up and the next one follows (src/room/tableSwipe.ts).
 * One floor covers the window in every frame and never moves, tables only move upwards, a slow table is waited for, no
 * answer ends in an explanation, no other table brings the old one back, the back button ends it, and with "Weniger
 * Bewegung" nothing moves.
 *   node scripts/qa/table-swipe.mjs [WxH,...]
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
  /** Per frame: how many floors are painted, whether one of them stands still over the whole window, and where the tables are. */
  await page.evaluate(() => {
    window.swipeFrames = [];
    const look = () => {
      if (document.querySelector('.table-swipe')) {
        const floors = [...document.querySelectorAll('[data-room-floor]')].filter((f) => {
          const style = getComputedStyle(f);
          return style.display !== 'none' && (f.matches('.m-floor') || style.backgroundImage !== 'none');
        });
        const covers = floors.some((f) => {
          const r = f.getBoundingClientRect();
          return r.left <= 0 && r.top <= 0 && r.right >= innerWidth && r.bottom >= innerHeight;
        });
        const tables = [...document.querySelectorAll('[data-room-table]')].map((t) => {
          const r = t.getBoundingClientRect();
          return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 / innerHeight, old: !!t.closest('.table-swipe-left') };
        });
        const watch = document.querySelector('.table-swipe-left ~ * [data-qa="watch-controls"]');
        const dock = watch?.closest('.m-dock-zone') ?? watch;
        window.swipeFrames.push({ floors: floors.length, covers, tables, controls: dock ? Number(getComputedStyle(dock).opacity) : 0 });
      }
      requestAnimationFrame(look);
    };
    look();
  });
  return { page, swipe: page.locator('[data-qa="table-swipe"]'), close: () => page.context().close().then(() => { a.table.dispose(); b.table.dispose(); }) };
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
      await run(id, { w, h, delay }, async ({ page, swipe }) => {
        await page.locator('[data-qa="next-table"]').click();
        await page.waitForTimeout(700);
        await shot(page, `table-swipe/${size}-${delay}`);
        check(!(await page.locator('[data-qa="table-gate"]').count()), id, 'no loading text on the way');
        await page.waitForURL(`**/room/${B}`);
        await swipe.waitFor({ state: 'detached', timeout: 8000 });
        const frames = await page.evaluate(() => window.swipeFrames);
        check(frames.length > 5 && frames.every((f) => f.floors === 1 && f.covers), id, `one still floor in ${frames.length} frames`);
        const of = (old) => frames.flatMap((f) => f.tables.filter((t) => t.old === old));
        const upwards = (path) => path.every((t, i) => i === 0 || (t.y <= path[i - 1].y + 0.002 && Math.abs(t.x - path[0].x) < 1.5));
        check(upwards(of(true)) && upwards(of(false)), id, 'the tables only move upwards');
        check(of(false).some((t) => t.y > 1) && of(true).some((t) => t.y < 0.2), id, 'the next one comes from below');
        check(frames.some((f) => f.controls > 0 && f.controls < 1), id, 'the controls fade in');
        check(await page.locator('.table-swipe-left').count() === 0, id, 'nothing of the swipe stays behind');
        const table = await page.locator('[data-room-table]').evaluate((el) => [getComputedStyle(el).scale, getComputedStyle(el).translate].join());
        check(table === 'none,none', id, `the new table stands in its place (${table})`);
        await page.evaluate(() => localStorage.setItem('pokerclub:name', 'Pia'));
        await page.locator('[data-qa="casual-play"]').click();
        await page.locator('.kyoto-seat.is-hero').first().waitFor({ timeout: 6000 });
        check(true, id, 'sitting down works after the swipe');
      });
    }
  }));

  const [w, h] = sizes[0].split('x').map(Number);
  await Promise.all([
    run('no answer', { w, h, delay: Infinity }, async ({ page, swipe }) => {
      await page.locator('[data-qa="next-table"]').click();
      await swipe.waitFor();
      await swipe.waitFor({ state: 'detached', timeout: 12_000 });
      await page.locator('[data-qa="gate-lobby"]').click();
      await page.locator('[data-qa="casual-public"]').waitFor();
      check(true, 'no answer', 'it ends at the message with the way to the lobby');
    }),
    run('no other table', { w, h }, async ({ page, swipe }) => {
      await page.unroute('**/api/match/watch');
      await page.route('**/api/match/watch', (r) => setTimeout(() => void r.fulfill({ status: 503, json: {} }), 350));
      await page.locator('[data-qa="next-table"]').click();
      await page.waitForTimeout(250);
      const scale = () => page.locator('[data-room-table]').evaluate((el) => getComputedStyle(el).scale);
      check(Number(await scale()) < 0.95, 'no other table', 'the tap answers at once: the table steps back');
      await page.locator('[data-qa="watch-controls"]', { hasText: /keinen (anderen )?Tisch/ }).waitFor({ timeout: 4000 });
      await page.waitForTimeout(500);
      check(await scale() === 'none' && !(await swipe.count()), 'no other table', 'the old table comes back');
      page.errors.length = 0;
    }),
    run('back button', { w, h, delay: Infinity }, async ({ page, swipe }) => {
      await page.locator('[data-qa="next-table"]').click();
      await swipe.waitFor();
      await page.waitForTimeout(300);
      await page.goBack();
      await swipe.waitFor({ state: 'detached', timeout: 1000 });
      check(page.url().endsWith(A), 'back button', 'ends it at once');
    }),
    run('reduced motion', { w, h, reducedMotion: 'reduce' }, async ({ page, swipe }) => {
      await page.locator('[data-qa="next-table"]').click();
      await swipe.waitFor();
      await swipe.waitFor({ state: 'detached', timeout: 6000 });
      const frames = await page.evaluate(() => window.swipeFrames);
      check(frames.every((f) => f.tables.every((t) => Math.abs(t.y - frames[0].tables[0].y) < 0.002)), 'reduced motion', `nothing moves in ${frames.length} frames`);
      check(await page.locator('[data-qa="next-table"]').isEnabled(), 'reduced motion', 'the new table is there');
    }),
  ]);
} finally {
  await browser.close();
}
console.log(fails.length ? `\n${fails.length} FAILED\n${fails.join('\n')}` : '\nall table swipe checks passed');
process.exit(fails.length ? 1 : 0);
