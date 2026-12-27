/**
 * Competitive lobby per stake and width, for a beginner and for somebody who may play everywhere, with a choice of tables:
 * no text lies on another text, nothing is cut, nothing leaves the screen, and the marks of the slider stand apart.
 *   node scripts/qa/lobby-comp.mjs <WxH,...> [tag]
 */
import { launch, openPage, settle, shot } from './harness.mjs';
import { textAudit } from './text-audit.mjs';
import { lobbyAt } from './scenes/kit.mjs';

const sizes = (process.argv[2] ?? '800x393').split(',').map((s) => s.split('x').map(Number));
const tag = process.argv[3] ?? 'lobby-comp';
const fails = [];
const TABLES = { tables: [{ roomCode: 'COMP-SHOGUN-MPQ7K2PX', freeSeats: 12, players: 4, humans: 1, avgRating: 2210, waitMs: 0 }], freeSeats: 12, existingWaitMs: 0, freshWaitMs: 8000, occupancyPct: 66 };
const PLAYERS = {
  beginner: { profile: { rp: 0 } },
  master: { profile: { bankroll: 1_250_000, rp: 2640 }, routes: { '**/api/match/**': (r) => r.fulfill({ json: TABLES }) } },
};
/** Runs in the page: Min, Mitte and Max under the slider, with the longest amounts too. */
const marksApart = () => {
  const marks = [...document.querySelectorAll('.lc-scale-stop > span')].map((el) => el.getBoundingClientRect());
  return marks.slice(1).map((mark, i) => Math.round(mark.left - marks[i].right)).filter((gap) => gap < 6).map((gap) => `two marks of the slider stand ${gap}px apart`);
};
const browser = await launch();
for (const [w, h] of sizes) {
  for (const [who, options] of Object.entries(PLAYERS)) {
    const page = await lobbyAt({ open: (more = {}) => openPage(browser, { w, h, dpr: 2, ...more }) }, '[data-qa="mode-competitive"]', options);
    await settle(page, 800);
    const tapOrClick = async (loc) => ((await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) ? loc.tap() : loc.click());
    const tiers = await page.evaluate(() => [...document.querySelectorAll('[data-qa^="tier-"]')].map((el) => el.getAttribute('data-qa')));
    for (const t of tiers) {
      await tapOrClick(page.locator(`[data-qa="${t}"]`));
      await settle(page, 500);
      const problems = [...(await page.evaluate(textAudit)), ...(await page.evaluate(marksApart))];
      const id = `${w}x${h}-${who}-${t}`;
      await shot(page, `${tag}/${id}`);
      console.log(`${problems.length ? 'FAIL' : 'ok  '} ${id} ${problems.join(' | ')}`);
      if (problems.length) fails.push(id);
    }
    await page.context().close();
  }
}
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall competitive lobby checks passed');
process.exit(fails.length ? 1 : 0);
