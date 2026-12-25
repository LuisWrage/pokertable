/**
 * The hand of the day: it plays to the question, takes one answer, says why, and is remembered. All four kinds of
 * situations fit their place, the dock covers no card and no stool.
 *   node scripts/qa/daily-hand.mjs [WxH,...]
 */
import { launch, openPage, BASE, settle, shot } from './harness.mjs';

const sizes = (process.argv[2] ?? '393x852,360x640,844x390,1440x900').split(',').map((s) => s.split('x').map(Number));
const DAY_MS = 24 * 60 * 60 * 1000;
let failed = 0;
const check = (ok, what) => {
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
};
const trouble = () => {
  const dock = document.querySelector('.daily-dock');
  const box = dock.getBoundingClientRect();
  const out = [...dock.querySelectorAll('button, p')].flatMap((el) => {
    const r = el.getBoundingClientRect();
    const off = r.left < 0 || r.right > innerWidth + 0.5 || r.top < 0 || r.bottom > innerHeight + 0.5;
    return [...(off ? [`${el.textContent} leaves the screen`] : []), ...(el.scrollWidth > el.clientWidth + 1 ? [`${el.textContent} is cut`] : []),
      ...(el.matches('button') && r.height < 44 ? [`${el.textContent} is ${r.height} high`] : [])];
  });
  const under = [...document.querySelectorAll('[data-qa="seat"], .kyoto-pcard')].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && Math.min(r.right, box.right) - Math.max(r.left, box.left) > 1 && Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top) > 1;
  }).length;
  return [...out, ...(under ? [`covers ${under} things`] : [])];
};

const browser = await launch();
await Promise.all(sizes.map(async ([w, h]) => {
  for (let kind = 0; kind < 4; kind++) {
    const page = await openPage(browser, { w, h, dpr: w > 1000 ? 1 : 2 });
    // The four kinds follow each other day by day. Only the date moves, the clock keeps running.
    await page.addInitScript((ahead) => { const now = Date.now; Date.now = () => now() + ahead; }, kind * DAY_MS);
    let asked = null;
    await page.route(/\/api\//, (r) => {
      const { pathname } = new URL(r.request().url());
      if (pathname !== '/api/daily') return r.fulfill({ status: 404, json: { error: 'ACCOUNTS_OFF' } });
      if (r.request().method() === 'GET') return r.fulfill({ json: { day: 0, answer: null } });
      asked = r.request().postDataJSON();
      return r.fulfill({ json: { day: asked.day, answer: asked.answer, all: { right: 31, of: 50 }, ...(kind % 2 ? { friends: { right: 2, of: 3 } } : {}) } });
    });
    await page.goto(`${BASE}/heute`);
    const at = `${w}x${h} ${kind}`;
    const started = Date.now();
    await page.waitForSelector('[data-qa="daily-question"]', { timeout: 20_000 });
    check(Date.now() - started < 14_000, `${at}: the question comes after ${((Date.now() - started) / 1000).toFixed(1)} s`);
    await settle(page, 900);
    const wrong = await page.evaluate(trouble);
    check(!wrong.length, `${at}: question ${wrong.join(', ')}`);
    await shot(page, `daily-${w}x${h}-${kind}-question`);
    await page.locator('.daily-dock [data-qa^="choice-"]').nth(kind % 2).click();
    await page.waitForSelector('[data-qa="daily-result"]');
    await settle(page, 1600);
    const bad = await page.evaluate(trouble);
    check(!bad.length, `${at}: result ${bad.join(', ')}`);
    check(asked && asked.visitor?.length >= 16, `${at}: the answer is sent`);
    await shot(page, `daily-${w}x${h}-${kind}-result`);
    if (kind === 0) {
      await page.reload();
      await page.waitForSelector('[data-qa="daily-result"]', { timeout: 6000 });
      check(true, `${at}: remembered after a reload`);
    }
    const errors = page.errors.filter((e) => !/404/.test(e));
    check(!errors.length, `${at}: no errors ${errors[0] ?? ''}`);
    await page.context().close();
  }
}));
await browser.close();
process.exit(failed ? 1 : 0);
