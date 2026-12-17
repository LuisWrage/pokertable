/**
 * Shop and Rangliste: text audit, opened shop item, own rank visible on entry, table preview out of the rows.
 *   node scripts/qa/lobby-sheets.mjs <WxH,...> [tag]
 */
import { launch, openPage, BASE, settle, shot } from './harness.mjs';
import { textAudit } from './text-audit.mjs';

const sizes = (process.argv[2] ?? '375x667,844x390').split(',').map((s) => s.split('x').map(Number));
const tag = process.argv[3] ?? 'lobby-sheets';
const fails = [];
const browser = await launch();
for (const [w, h] of sizes) {
  const page = await openPage(browser, { w, h, dpr: 2 });
  await page.goto(`${BASE}/`);
  await settle(page, 1500);
  const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  const hit = (loc) => (touch ? loc.tap() : loc.click());
  const station = async (name, extra = []) => {
    const problems = [...(await page.evaluate(textAudit)), ...extra];
    const id = `${w}x${h}-${name}`;
    await shot(page, `${tag}/${id}`);
    console.log(`${problems.length ? 'FAIL' : 'ok  '} ${id} ${problems.join(' | ')}`);
    if (problems.length) fails.push(id);
  };
  const planeOpacity = () => page.evaluate(() => {
    const p = document.querySelector('.lc-plane'); if (!p) return 0;
    let op = 1; for (let e = p; e && e.nodeType === 1; e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
    return op;
  });
  await hit(page.locator('[data-qa="mode-rangliste"]'));
  await settle(page, 1000);
  const rank = await page.evaluate(() => {
    const vh = innerHeight; const out = [];
    const me = document.querySelector('.lc-row.is-you');
    if (!me) return ['own rank row not found'];
    const r = me.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (r.top < 0 || r.bottom > vh || !top || !(me === top || me.contains(top))) out.push(`own rank not visible on entry (${Math.round(r.top)}..${Math.round(r.bottom)} of ${vh})`);
    const head = document.querySelector('.lc-sheet-title'); const nav = document.querySelector('.lc-nav');
    if (head && nav) out.push(`INFO gap ${Math.round(head.getBoundingClientRect().top - nav.getBoundingClientRect().bottom)}`);
    return out;
  });
  const po = await planeOpacity();
  await station('rangliste', [...rank.filter((x) => !x.startsWith('INFO')), ...(po > (w > 900 && h > 520 ? 0.31 : 0.05) ? [`table preview still shows behind the rows (opacity ${po.toFixed(2)})`] : [])]);
  console.log('   ', rank.filter((x) => x.startsWith('INFO')).join(' '));
  await hit(page.locator('[data-qa="mode-shop"]'));
  await settle(page, 1000);
  const po2 = await planeOpacity();
  await station('shop', po2 > (w > 900 && h > 520 ? 0.31 : 0.05) ? [`table preview still shows behind the rows (opacity ${po2.toFixed(2)})`] : []);
  const items = await page.evaluate(() => [...document.querySelectorAll('[data-qa^="shop-item-"]')].map((e) => e.getAttribute('data-qa')));
  for (const it of items) {
    await page.locator(`[data-qa="${it}"]`).scrollIntoViewIfNeeded();
    await hit(page.locator(`[data-qa="${it}"]`));
    await settle(page, 700);
    const d = await page.evaluate((it) => {
      const vh = innerHeight, vw = innerWidth; const out = [];
      const big = document.querySelector('[data-qa="shop-detail"] .lc-exhibit, .lc-fach.is-open .lc-exhibit');
      if (!big) return ['no preview'];
      const r = big.getBoundingClientRect();
      if (r.top < -1 || r.bottom > vh + 1 || r.left < -1 || r.right > vw + 1) out.push(`preview not fully visible (${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)})`);
      out.push(`INFO preview ${Math.round(r.width)}x${Math.round(r.height)}`);
      if (document.querySelector('[data-qa="shop"] button:not(.lc-fach):not([data-qa="shop-detail-close"])')) out.push('unexpected button in the shop (buy?)');
      return out;
    }, it);
    await station(it, d.filter((x) => !x.startsWith('INFO')));
    console.log('   ', d.filter((x) => x.startsWith('INFO')).join(' '));
  }
  await page.context().close();
}
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall sheet checks passed');
process.exit(fails.length ? 1 : 0);
