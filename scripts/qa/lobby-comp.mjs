/**
 * Competitive lobby per stake and width: no text lies on another text, nothing is cut, nothing leaves the screen.
 *   node scripts/qa/lobby-comp.mjs <WxH,...> [tag] [tiers]
 */
import { launch, openPage, BASE, settle, shot } from './harness.mjs';
import { textAudit } from './text-audit.mjs';

const sizes = (process.argv[2] ?? '800x393').split(',').map((s) => s.split('x').map(Number));
const tag = process.argv[3] ?? 'lobby-comp';
const fails = [];
const browser = await launch();
for (const [w, h] of sizes) {
  const page = await openPage(browser, { w, h, dpr: 2 });
  await page.goto(`${BASE}/`);
  await settle(page, 1500);
  const tapOrClick = async (loc) => ((await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) ? loc.tap() : loc.click());
  await tapOrClick(page.locator('[data-qa="mode-competitive"]'));
  await settle(page, 800);
  const tiers = await page.evaluate(() => [...document.querySelectorAll('[data-qa^="tier-"]')].map((el) => el.getAttribute('data-qa')));
  for (const t of tiers) {
    await tapOrClick(page.locator(`[data-qa="${t}"]`));
    await settle(page, 500);
    const problems = await page.evaluate(textAudit);
    const id = `${w}x${h}-${t}`;
    await shot(page, `${tag}/${id}`);
    console.log(`${problems.length ? 'FAIL' : 'ok  '} ${id} ${problems.join(' | ')}`);
    if (problems.length) fails.push(id);
  }
  await page.context().close();
}
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall competitive lobby checks passed');
process.exit(fails.length ? 1 : 0);
