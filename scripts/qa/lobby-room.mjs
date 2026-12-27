/**
 * What the lobby makes of the height it is given, in the windows a browser really leaves: the table is at least so high,
 * and what one sets for a game is in sight without scrolling.
 *   node scripts/qa/lobby-room.mjs [WxH,...] [scene,...]
 */
import { launch, openPage, atRest } from './harness.mjs';
import { LOBBY } from './scenes/lobby.mjs';

/** On its side the settings of a new table may scroll, as long as so many lines of them are in sight. */
const ON_ITS_SIDE = { 'lobby-casual': { table: 120 }, 'lobby-create': { lines: 4 }, 'lobby-competitive': { all: true }, 'lobby-search': { all: true } };
/** [window]: per scene the least height of the table with its stools, and whether everything one can press is in sight. */
const EXPECTED = {
  '393x660': { 'lobby-casual': { table: 190 }, 'lobby-create': { all: true }, 'lobby-competitive': { table: 130, all: true }, 'lobby-search': { table: 130, all: true }, 'lobby-search-waiting': { table: 130 } },
  '360x740': { 'lobby-casual': { table: 190 }, 'lobby-create': { all: true }, 'lobby-competitive': { table: 130, all: true } },
  '402x778': { 'lobby-casual': { table: 210 }, 'lobby-create': { table: 95, all: true }, 'lobby-competitive': { table: 190, all: true }, 'lobby-search': { table: 190, all: true } },
  '734x343': ON_ITS_SIDE,
  '667x375': ON_ITS_SIDE,
  '1024x694': { 'lobby-casual': { table: 290 }, 'lobby-create': { all: true }, 'lobby-competitive': { all: true } },
  '1280x633': { 'lobby-casual': { table: 290 }, 'lobby-create': { all: true }, 'lobby-competitive': { all: true }, 'lobby-search': { all: true } },
};

/** Runs in the page. */
const measure = () => {
  const stage = document.querySelector('.lc-stage');
  const boxes = [...stage.querySelectorAll('.lc-table-img, .lc-stool:not(.is-away)')].map((el) => el.getBoundingClientRect());
  const stands = Number(getComputedStyle(stage.querySelector('.lc-plane')).opacity) > 0.9;
  const menu = [...document.querySelectorAll('.lc-dock')].find((el) => el.checkVisibility({ visibilityProperty: true }));
  const whole = (el) => {
    const { top, bottom } = el.getBoundingClientRect();
    // On its side the list of Competitive lays its parts into the menu and has no box of its own.
    const list = el.closest('.lc-set-list');
    const shown = list?.checkVisibility() ? list.getBoundingClientRect() : { top: 0, bottom: innerHeight };
    return top >= Math.max(0, shown.top) - 1 && bottom <= Math.min(innerHeight, shown.bottom) + 1;
  };
  const all = (what) => [...menu.querySelectorAll(what)].filter((el) => el.checkVisibility({ visibilityProperty: true }));
  return {
    table: stands ? Math.round(Math.max(...boxes.map((b) => b.bottom)) - Math.min(...boxes.map((b) => b.top))) : 0,
    lines: all('.lc-set-list :is(.lc-set, .lc-fold)').filter(whole).length,
    hidden: all('button, input, [role="slider"]').filter((el) => !whole(el)).map((el) => (el.getAttribute('aria-label') ?? el.textContent).trim().slice(0, 30)),
  };
};

const sizes = process.argv[2]?.split(',') ?? Object.keys(EXPECTED);
const only = process.argv[3]?.split(',');
const jobs = sizes.flatMap((size) => Object.entries(EXPECTED[size]).filter(([scene]) => only?.includes(scene) ?? true).map(([scene, least]) => ({ size, scene, least })));
const browser = await launch();
let fails = 0;
const lane = async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const { size, scene, least } = job;
    const [w, h] = size.split('x').map(Number);
    let page;
    const problems = [];
    let is;
    try {
      page = await LOBBY[scene]({ open: (more = {}) => openPage(browser, { w, h, ...more }), picture: async () => {} });
      await atRest(page);
      is = await page.evaluate(measure);
      if (is.table < (least.table ?? 0)) problems.push(`the table is ${is.table}px high, not ${least.table}`);
      if (is.lines < (least.lines ?? 0)) problems.push(`only ${is.lines} lines in sight`);
      if (least.all && is.hidden.length) problems.push(`out of sight: ${is.hidden.join(' | ')}`);
    } catch (e) {
      problems.push(String(e).split('\n')[0]);
    } finally {
      await page?.context().close();
    }
    if (problems.length) fails += 1;
    console.log(`${problems.length ? 'FAIL' : 'ok  '} ${size} ${scene}: table ${is?.table}, lines ${is?.lines}, out of sight ${is?.hidden.length}${problems.map((p) => `\n       ${p}`).join('')}`);
  }
};
await Promise.all([lane(), lane()]);
await browser.close();
console.log(fails ? `\n${fails} FAILED` : '\nthe lobby makes good use of every height');
process.exit(fails ? 1 : 0);
