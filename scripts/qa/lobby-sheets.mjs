/**
 * Shop and Rangliste: text audit, opened shop item, own rank visible on entry, table preview out of the rows.
 *   node scripts/qa/lobby-sheets.mjs <WxH,...> [tag] [rangliste]     (rangliste: without the shop)
 */
import { launch, openPage, BASE, settle, shot } from './harness.mjs';
import { textAudit } from './text-audit.mjs';

const sizes = (process.argv[2] ?? '375x667,844x390').split(',').map((s) => s.split('x').map(Number));
const tag = process.argv[3] ?? 'lobby-sheets';
const boardOnly = process.argv[4] === 'rangliste';
const fails = [];
const browser = await launch();
for (const [w, h] of sizes) {
  const page = await openPage(browser, { w, h, dpr: 2 });
  // A player with some ranked hands: without any there is no own place to show.
  await page.addInitScript(() => localStorage.setItem('kyoto_competitive_profile_v1', JSON.stringify({ playerId: 'qa', displayName: 'Layouttest', rp: 340, sessionsPlayed: 21, handsPlayed: 612, netBbTotal: 88.5 })));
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
  // One press to the top of the table and one back to the own row; the name never runs into its neighbours.
  const jump = page.locator('[data-qa="board-jump"]');
  const ownInView = () => { const b = document.querySelector('.lc-board-scroll').getBoundingClientRect(); const r = document.querySelector('.lc-row.is-you').getBoundingClientRect(); return r.top >= b.top && r.bottom <= b.bottom; };
  const steps = [];
  await hit(jump);
  // The list glides over some hundred rows; how long that takes is up to the browser and the computer.
  await page.waitForFunction(() => document.querySelector('.lc-board-scroll').scrollTop <= 1, null, { timeout: 5000 }).catch(() => {});
  if (await page.evaluate(() => document.querySelector('.lc-board-scroll').scrollTop) > 1) steps.push('"Zur Spitze" does not reach the top');
  steps.push(...await page.evaluate(() => [...document.querySelectorAll('.lc-board-scroll .lc-row')].flatMap((row) => {
    const cells = [...row.children].filter((c) => getComputedStyle(c).display !== 'none');
    return cells.slice(1).flatMap((c, i) => (cells[i].scrollWidth > cells[i].clientWidth + 1 && cells[i].clientWidth ? [`"${cells[i].textContent}" is wider than its column`] : []));
  })));
  await station('rangliste-top', steps);
  await hit(jump);
  await page.waitForFunction(ownInView, null, { timeout: 5000 }).catch(() => {});
  if (!(await page.evaluate(ownInView))) { console.log(`FAIL ${w}x${h} "Zu meinem Platz" does not show the own row`); fails.push('jump back'); }
  if (boardOnly) {
    await page.context().close();
    continue;
  }
  await hit(page.locator('[data-qa="mode-shop"]'));
  await settle(page, 1000);
  const po2 = await planeOpacity();
  await station('shop', po2 > (w > 900 && h > 520 ? 0.31 : 0.05) ? [`table preview still shows behind the rows (opacity ${po2.toFixed(2)})`] : []);
  const items = await page.evaluate(() => [...document.querySelectorAll('[data-qa="shop"] :is([data-qa^="equip-"]:last-child, [data-qa^="set-open-"])')].map((e) => e.getAttribute('data-qa')));
  // A tap on a piece opens the try-on: the own seat fully in view, the way out in reach, nothing to buy.
  for (const it of items) {
    await page.locator(`[data-qa="${it}"]`).scrollIntoViewIfNeeded();
    await hit(page.locator(`[data-qa="${it}"]`));
    await settle(page, 400);
    const d = await page.evaluate(() => {
      const out = [];
      const panel = document.querySelector('[data-qa="tryon"]');
      if (!panel) return ['the try-on did not open'];
      for (const [name, el] of [['stage', panel.querySelector('[data-qa="tryon-stage"]')], ['close', panel.querySelector('[data-qa="tryon-close"]')], ['action', panel.querySelector('[data-qa="tryon-wear"]')]]) {
        const r = el?.getBoundingClientRect();
        if (!r || r.top < -1 || r.bottom > innerHeight + 1 || r.left < -1 || r.right > innerWidth + 1) out.push(`${name} not fully visible`);
      }
      if ([...document.querySelectorAll('button')].some((el) => /kaufen/i.test(el.textContent))) out.push('something can be bought');
      return out;
    });
    await station(it, d);
    await page.keyboard.press('Escape');
    await page.locator('[data-qa="tryon"]').waitFor({ state: 'detached', timeout: 4000 });
  }
  await page.context().close();
}
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall sheet checks passed');
process.exit(fails.length ? 1 : 0);
