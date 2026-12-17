/**
 * Animation performance, measured in the page. For each scene the page records every animation frame
 * (requestAnimationFrame deltas), every long task (PerformanceObserver, > 50 ms) and which CSS properties
 * running animations touch; Chromium's own counters (layouts, style recalcs, script time) come over CDP.
 * Scenes: deal, own fold, sticker tray + sent sticker (phone), all-in runout with showdown.
 * Each scene runs at normal CPU speed and with CDP CPU throttling (default 4x, a slow phone).
 *
 * Headless Chromium in a container renders in software: the numbers compare builds and catch jank caused by
 * layout or script, they are not a device measurement.
 *   node scripts/qa/perf.mjs [WxH:seats,...] [tag]
 * Budgets (fail = exit 1): at 1x no long task over 100 ms and at most 5 % of frames over 34 ms inside a scene.
 * The throttled runs have no time budget (they are reported as measured; a hand's first deal costs one task of
 * 200 to 400 ms at 4x: first raster of the cards plus the audio context). At every speed running animations
 * may only move transform, opacity, filter and paint-only properties, never a layout property.
 */
import fs from 'node:fs';
import path from 'node:path';
import { launch, openPage, MockRoom, BASE, OUT, riggedDeck, heroDeck, defaultPolicy, raiseThenFold, settle } from './harness.mjs';

const scenes = (process.argv[2] ?? '393x852:9,375x667:9,1366x768:6').split(',').map((s) => {
  const [size, seats] = s.split(':');
  const [w, h] = size.split('x').map(Number);
  return { w, h, seats: Number(seats ?? 6) };
});
const tag = process.argv[3] ?? 'perf';
const RATES = (process.env.PERF_RATES ?? '1,4').split(',').map(Number);
const fails = [];
const rows = [];
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };

const RECORDER = () => {
  const P = (window.__perf = { on: false, last: 0, deltas: [], long: [], props: {} });
  try {
    new PerformanceObserver((list) => { if (P.on) for (const e of list.getEntries()) P.long.push(Math.round(e.duration)); }).observe({ entryTypes: ['longtask'] });
  } catch { /* not supported */ }
  let n = 0;
  const tick = (t) => {
    if (P.on) {
      if (P.last) P.deltas.push(t - P.last);
      P.last = t;
      if (n++ % 6 === 0) {
        for (const a of document.getAnimations()) {
          if (a.playState !== 'running') continue;
          let frames = [];
          try { frames = a.effect?.getKeyframes?.() ?? []; } catch { /* detached */ }
          for (const k of frames) for (const p of Object.keys(k)) {
            if (p === 'offset' || p === 'easing' || p === 'composite' || p === 'computedOffset') continue;
            P.props[p] = (P.props[p] ?? 0) + 1;
          }
        }
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  P.start = () => { P.deltas = []; P.long = []; P.props = {}; P.last = 0; P.on = true; };
  P.stop = () => { P.on = false; return { deltas: P.deltas, long: P.long, props: P.props }; };
};

/** Properties the compositor can animate without layout or paint of the page. */
const CHEAP = new Set(['transform', 'opacity', 'filter', 'backdropFilter', 'translate', 'rotate', 'scale', 'offsetDistance', 'clipPath', 'strokeDashoffset', 'strokeDasharray', 'visibility']);
/** Paint-only properties (no layout); allowed, listed in the report. */
const PAINT = new Set(['boxShadow', 'backgroundColor', 'color', 'borderColor', 'outlineColor', 'fill', 'stroke', 'background', 'backgroundPosition', 'textShadow', 'maskPosition', 'webkitMaskPosition', 'backgroundPositionX', 'backgroundPositionY', 'borderTopColor', 'borderRightColor', 'borderBottomColor', 'borderLeftColor']);

const metricsOf = async (cdp) => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
const pct = (arr, p) => { if (!arr.length) return 0; const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };

async function record(page, cdp, id, rate, name, ms, run) {
  const m0 = await metricsOf(cdp);
  await page.evaluate(() => window.__perf.start());
  await run();
  await page.waitForTimeout(ms);
  const rec = await page.evaluate(() => window.__perf.stop());
  const m1 = await metricsOf(cdp);
  const d = rec.deltas;
  const over34 = d.filter((x) => x > 34).length;
  const over50 = d.filter((x) => x > 50).length;
  const row = {
    size: id, cpu: `${rate}x`, scene: name, frames: d.length,
    fps: d.length ? Math.round((1000 * d.length) / d.reduce((a, b) => a + b, 0)) : 0,
    medianMs: +pct(d, 50).toFixed(1), p95Ms: +pct(d, 95).toFixed(1), maxMs: +Math.max(0, ...d).toFixed(1),
    over34, over34Pct: d.length ? +((100 * over34) / d.length).toFixed(1) : 0, over50,
    longTasks: rec.long.length, longestTaskMs: Math.max(0, ...rec.long),
    layouts: Math.round(m1.LayoutCount - m0.LayoutCount), styleRecalcs: Math.round(m1.RecalcStyleCount - m0.RecalcStyleCount),
    layoutMs: Math.round(1000 * (m1.LayoutDuration - m0.LayoutDuration)), styleMs: Math.round(1000 * (m1.RecalcStyleDuration - m0.RecalcStyleDuration)),
    scriptMs: Math.round(1000 * (m1.ScriptDuration - m0.ScriptDuration)),
    props: Object.keys(rec.props).sort(),
  };
  rows.push(row);
  console.log(`     ${id} ${rate}x ${name}: ${row.frames} frames, ${row.fps} fps, median ${row.medianMs} / p95 ${row.p95Ms} / max ${row.maxMs} ms, >34ms ${row.over34} (${row.over34Pct} %), long tasks ${row.longTasks} (max ${row.longestTaskMs} ms), layouts ${row.layouts} (${row.layoutMs} ms), style ${row.styleRecalcs} (${row.styleMs} ms), script ${row.scriptMs} ms`);
  check(d.length > 20, `${id} ${rate}x ${name}: frames were produced (${d.length})`);
  if (rate === 1) {
    check(row.longestTaskMs <= 100, `${id} 1x ${name}: no long task over 100 ms (${row.longestTaskMs} ms)`);
    check(row.over34Pct <= 5, `${id} 1x ${name}: at most 5 % of frames over 34 ms (${row.over34Pct} %)`);
  } else if (row.longestTaskMs > 200) {
    // Throttled runs are a measurement, not a gate: the numbers go into the report as they are.
    console.log(`note ${id} ${rate}x ${name}: longest task ${row.longestTaskMs} ms under ${rate}x CPU throttling`);
  }
  const costly = row.props.filter((p) => !CHEAP.has(p) && !PAINT.has(p));
  check(costly.length === 0, `${id} ${rate}x ${name}: running animations touch no layout property ${costly.join(', ')}`);
  return row;
}

async function open(browser, { w, h }, roomOpts, rate) {
  const room = await new MockRoom(roomOpts).init();
  const page = await openPage(browser, { w, h, dpr: 2 });
  await page.addInitScript(RECORDER);
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForFunction(() => !!document.querySelector('[data-qa="seat"], [data-qa="portrait-table"], .kyoto-stage'), null, { timeout: 15000 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  return { room, page, cdp };
}

const browser = await launch();
for (const sc of scenes) {
  const id = `${sc.w}x${sc.h}-${sc.seats}max`;
  for (const rate of RATES) {
    // Table scene: deal, own fold, sticker.
    {
      const { room, page, cdp } = await open(browser, sc, { seats: sc.seats, decks: [heroDeck(sc.seats)] }, rate);
      const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
      const press = (loc) => (coarse ? loc.tap() : loc.click());
      await room.fill(0);
      await room.seatHero(0);
      await settle(page, 1200);
      await record(page, cdp, id, rate, 'deal', 2400, () => room.start());
      await room.runTo(0, sc.seats === 2 ? defaultPolicy : raiseThenFold(25));
      await settle(page, 1500);
      const trigger = page.locator('[data-qa="sticker-trigger"]');
      if (await trigger.count()) {
        await record(page, cdp, id, rate, 'sticker', 2200, async () => {
          await press(trigger.first());
          await page.waitForTimeout(450);
          const b = page.locator('[data-qa="sticker-tray"] button, [data-qa="sticker-menu"] button').first();
          if (await b.count()) await press(b);
        });
        await page.keyboard.press('Escape');
        await settle(page, 300);
      }
      await record(page, cdp, id, rate, 'fold', 1600, () => press(page.locator('[data-action="fold"]').first()));
      check(page.errors.length === 0, `${id} ${rate}x table scene: no page errors ${page.errors.slice(0, 2)}`);
      await page.context().close();
    }
    // All-in runout with showdown (heads-up, as in showdown-allin.mjs).
    {
      const deck = riggedDeck([['3H', 'KS'], ['8D', '7H']], ['3C', 'JH', '6S', '5S', 'KC']);
      const { room, page, cdp } = await open(browser, sc, { seats: 2, sb: 10, bb: 20, stack: 2000, names: ['Sora'], decks: [deck], timings: { runoutStepMs: 1200, showdownHoldMs: 6000 } }, rate);
      const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
      const press = (loc) => (coarse ? loc.tap() : loc.click());
      await room.fill(0);
      await room.seatHero(0, 'Hero');
      await room.start();
      await settle(page, 1500);
      const shove = (st, seat) => (st.street === 'preflop' ? ['allin'] : defaultPolicy(st, seat));
      await room.runTo(0, shove);
      if (!room.state().seats.some((x) => x && x.status === 'allin')) {
        const limp = page.locator('[data-action="call"]').first();
        await limp.waitFor({ timeout: 8000 });
        await press(limp);
        await settle(page, 500);
        await room.runTo(0, shove);
      }
      await settle(page, 1200);
      const btn = page.locator('[data-action="call"], [data-action="allin"]').first();
      await btn.waitFor({ timeout: 8000 });
      await record(page, cdp, `${sc.w}x${sc.h}-2max`, rate, 'all-in runout + showdown', 6800, () => press(btn));
      check(room.state().street === 'showdown', `${sc.w}x${sc.h} ${rate}x runout reached the showdown`);
      check(page.errors.length === 0, `${sc.w}x${sc.h} ${rate}x runout: no page errors ${page.errors.slice(0, 2)}`);
      await page.context().close();
    }
  }
}
await browser.close();
fs.mkdirSync(path.join(OUT, tag), { recursive: true });
fs.writeFileSync(path.join(OUT, tag, 'perf.json'), JSON.stringify(rows, null, 2));
console.log(`\nwritten ${path.join(OUT, tag, 'perf.json')}`);
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall performance budgets held');
process.exit(fails.length ? 1 : 0);
