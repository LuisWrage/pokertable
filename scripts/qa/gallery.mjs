/**
 * One picture of every screen in every state and every supported size, for before/after comparisons and design reviews.
 *   node scripts/qa/gallery.mjs [WxH,...|all] [scene,...|all] [tag] [read]
 * The scenes stand in scenes/, their names say what they show. "read" also measures every text against what lies behind it
 * and looks for buttons without a name (contrast.mjs).
 * Pictures land in <QA_OUT>/<tag>/<scene>/<WxH>.png. A page error or a missing screen fails the run.
 * QA_LANES (default 3) pages work side by side; QA_DPR=2 takes the desktop sizes sharp, for pictures a person looks at.
 */
import { atRest, launch, openPage, shot } from './harness.mjs';
import { hardToRead } from './contrast.mjs';
import { AROUND } from './scenes/around.mjs';
import { EVENING } from './scenes/evening.mjs';
import { LOBBY } from './scenes/lobby.mjs';
import { RESULTS } from './scenes/results.mjs';
import { TABLE } from './scenes/table.mjs';

const SCENES = { ...LOBBY, ...TABLE, ...RESULTS, ...AROUND, ...EVENING };
const ALL_SIZES = '360x740,375x667,393x852,402x874,440x956,667x375,844x390,852x393,956x440,768x1024,1024x768,1280x720,1366x768,1440x900,1920x1080,2560x1440';
const arg = (i, all) => (!process.argv[i] || process.argv[i] === 'all' ? all : process.argv[i]);
const sizes = arg(2, ALL_SIZES).split(',').map((s) => s.split('x').map(Number));
const wanted = arg(3, Object.keys(SCENES).join(',')).split(',');
const tag = process.argv[4] ?? 'gallery';
const measuresText = process.argv[5] === 'read';
const unknown = wanted.filter((name) => !SCENES[name]);
if (unknown.length) {
  console.log(`No such scene: ${unknown.join(', ')}. There are: ${Object.keys(SCENES).join(', ')}`);
  process.exit(1);
}

/** A page that never answers fails its own scene, not the whole run. */
const inTime = (step) => Promise.race([step, new Promise((_, no) => { setTimeout(() => no(new Error('no answer within 45 s')), 45_000).unref(); })]);

const jobs = wanted.flatMap((name) => sizes.map(([w, h]) => ({ name, w, h })));
const fails = [];
const browser = await launch();
async function lane() {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const { name, w, h } = job;
    const id = `${w}x${h}`;
    const pages = [];
    const ctx = {
      open: async (more = {}) => { const p = await openPage(browser, { w, h, dpr: Number(process.env.QA_DPR) || (w > 1000 ? 1 : 2), ...more }); pages.push(p); return p; },
      /** A picture on the way to the state of the scene. */
      picture: async (page, of) => { await atRest(page); await shot(page, `${tag}/${of}/${id}`); },
    };
    try {
      const page = await inTime(SCENES[name](ctx));
      await inTime(ctx.picture(page, name));
      if (measuresText) fails.push(...(await inTime(hardToRead(page))).map((line) => `${name} ${id}: ${line}`));
      // Scenes without a server behind them get their refusals on purpose.
      const errors = page.errors.filter((e) => !/404|410|500|ERR_FAILED/.test(e));
      if (errors.length) fails.push(`${name} ${id}: ${errors[0].slice(0, 160)}`);
    } catch (e) {
      fails.push(`${name} ${id}: ${String(e).split('\n')[0].slice(0, 200)}`);
      if (pages[0]) await shot(pages[0], `${tag}/${name}/${id}-FAILED`).catch(() => {});
    }
    for (const p of pages) await inTime(p.context().close()).catch(() => fails.push(`${name} ${id}: the page does not close`));
  }
}
await Promise.all(Array.from({ length: Number(process.env.QA_LANES ?? 3) }, lane));
await browser.close();
for (const f of fails) console.log(`FAIL ${f}`);
console.log(fails.length ? `\n${fails.length} FAILED` : `\n${wanted.length} screens in ${sizes.length} sizes taken`);
process.exit(fails.length ? 1 : 0);
