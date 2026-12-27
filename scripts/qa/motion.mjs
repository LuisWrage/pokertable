/**
 * How the bar and the windows move: a button sinks at once, the switches turn into buttons, the amounts, the drawer, the
 * dialog and a message come and go. Only transform and opacity change, so no frame lays the page out anew; with less
 * motion nothing travels, it only fades.
 *   node scripts/qa/motion.mjs [WxH …]
 */
import { heroTurnScene, launch, settle } from './harness.mjs';

const sizes = process.argv.slice(2).length ? process.argv.slice(2) : ['393x852', '852x393', '1440x900'];
/** What a press has to show, and by when. */
const ANSWER_MS = 100;
/** The longest any of it takes (--dur-move), with the frames around it. */
const LONGEST_MS = 320 + 120;
/** Travel that does not count: rounding, and the lid of a button that settles. */
const STILL_PX = 1;
const failed = [];
const check = (ok, text) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`);
  if (!ok) failed.push(text);
};

/** Page side: follows whatever matches, frame by frame, from the moment it is there: its place in the layout, on the screen, its opacity. */
const WATCH = () => {
  window.__watch = (selector) => {
    const frames = [];
    const from = performance.now();
    let on = true;
    const look = () => {
      if (!on) return;
      const el = document.querySelector(selector);
      if (el) {
        const r = el.getBoundingClientRect();
        let opacity = 1;
        for (let up = el; up; up = up.parentElement) opacity *= Number(getComputedStyle(up).opacity);
        frames.push({ t: performance.now() - from, lay: [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight].join(), x: r.left, y: r.top, opacity });
      } else if (frames.length) frames.gone ??= performance.now() - from;
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
    return () => { on = false; return { frames, gone: frames.gone ?? null }; };
  };
};

const range = (values) => (values.length ? Math.max(...values) - Math.min(...values) : 0);
async function follow(page, selector, act, ms = 700) {
  await page.evaluate((s) => { window.__stop = window.__watch(s); }, selector);
  await act();
  await page.waitForTimeout(ms);
  return page.evaluate(() => window.__stop());
}
function judge(id, seen, { calm, comes }) {
  const { frames } = seen;
  check(frames.length > 0, `${id} is there`);
  if (!frames.length) return;
  check(new Set(frames.map((f) => f.lay)).size === 1, `${id} keeps its place in the layout while it moves (${[...new Set(frames.map((f) => f.lay))].join(' | ')})`);
  const travel = Math.max(range(frames.map((f) => f.x)), range(frames.map((f) => f.y)));
  if (calm) check(travel <= STILL_PX, `${id} does not travel with less motion (${travel.toFixed(1)} px)`);
  const last = frames.at(-1);
  if (comes) {
    const rest = frames.find((f) => Math.abs(f.x - last.x) < STILL_PX && Math.abs(f.y - last.y) < STILL_PX && f.opacity > 0.98);
    const took = rest ? rest.t - frames[0].t : Infinity;
    check(took <= LONGEST_MS, `${id} has arrived after ${Math.round(took)} ms`);
  } else check(seen.gone !== null, `${id} is gone (${seen.gone === null ? 'still there' : `${Math.round(seen.gone)} ms`})`);
}

const browser = await launch();
for (const size of sizes) for (const calm of [false, true]) {
  const [w, h] = size.split('x').map(Number);
  const id = `${size}${calm ? ' less motion' : ''}`;
  const { page, room } = await heroTurnScene(browser, { w, h });
  await page.emulateMedia({ reducedMotion: calm ? 'reduce' : 'no-preference' });
  await page.evaluate(WATCH);

  // A press: the lid is down before anybody can wonder.
  const fold = await page.locator('[data-action="fold"]').boundingBox();
  await page.evaluate(() => {
    const lid = document.querySelector('[data-action="fold"] .ui-btn-lid');
    const rest = lid.getBoundingClientRect().top;
    const deep = parseFloat(getComputedStyle(lid.parentElement).getPropertyValue('--thick')) || 1;
    window.__sunk = new Promise((resolve) => {
      window.addEventListener('pointerdown', () => {
        const from = performance.now();
        const look = () => (lid.getBoundingClientRect().top - rest >= Math.min(1, deep) ? resolve(performance.now() - from) : performance.now() - from > 1000 ? resolve(Infinity) : requestAnimationFrame(look));
        look();
      }, { once: true, capture: true });
    });
  });
  await page.mouse.move(fold.x + fold.width / 2, fold.y + fold.height / 2);
  await page.mouse.down();
  const sunk = await page.evaluate(() => window.__sunk);
  check(sunk <= ANSWER_MS, `${id} a pressed button sinks after ${Math.round(sunk)} ms`);
  await page.mouse.move(2, h / 2);
  await page.mouse.up();

  if (h > w) {
    const open = await follow(page, '.m-raise', () => page.locator('[data-action="open-raise"]').click());
    judge(`${id} the amounts`, open, { calm, comes: true });
    judge(`${id} the amounts, closed again,`, await follow(page, '.m-raise', () => page.locator('[data-qa="raise-close"]').click()), { calm });
  }

  const menu = page.locator('[aria-label="Menü öffnen"]').first();
  judge(`${id} the menu`, await follow(page, '.ui-drawer', () => menu.click()), { calm, comes: true });
  judge(`${id} the question`, await follow(page, '.ui-dialog', () => page.getByRole('button', { name: 'Tisch verlassen' }).first().click()), { calm, comes: true });
  judge(`${id} the question, answered,`, await follow(page, '.ui-dialog', () => page.getByRole('button', { name: 'Hier bleiben' }).click()), { calm });
  judge(`${id} the menu, closed again,`, await follow(page, '.ui-drawer', () => page.keyboard.press('Escape')), { calm });

  // The turn changes: buttons go, switches come, and the other way round.
  await settle(page, 200);
  const st = room.state();
  const toggles = await follow(page, '.act-pre', () => room.table.handleMessage(room.pageConnId, { type: 'game:action', handId: st.handId, actionSeq: st.actionSeq, action: 'call' }));
  judge(`${id} the switches`, toggles, { calm, comes: true });
  const keys = await follow(page, '.act-keys', () => room.runTo(0));
  judge(`${id} the buttons of the next turn`, keys, { calm, comes: true });
  check(keys.frames[0]?.opacity === 1, `${id} the buttons are whole from the first frame`);
  await page.context().close();
}
await browser.close();
console.log(failed.length ? `FAILED ${failed.length}` : 'all checks passed');
process.exit(failed.length ? 1 : 0);
