/**
 * Menus and sheets at the table: every control in them answers on 44 x 44 px, long content scrolls inside the sheet
 * (never the page), and closing hands the focus back to the button that opened it.
 *   node scripts/qa/overlays.mjs <WxH,...>
 */
import { launch, heroTurnScene, settle, shot } from './harness.mjs';

const sizes = (process.argv[2] ?? '393x852,852x393').split(',').map((s) => s.split('x').map(Number));
const fails = [];
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) fails.push(msg);
};
const audit = (page, rootSel) => page.evaluate((rootSel) => {
  const root = document.querySelector(rootSel);
  if (!root) return { missing: true, small: [], scroll: false };
  const vh = window.innerHeight;
  const small = [];
  for (const el of root.querySelectorAll('button, a[href], input, select, [role="switch"], [role="tab"]')) {
    el.scrollIntoView({ block: 'center' }); // a button half below the fold is no small button
    const r0 = el.getBoundingClientRect();
    if (el.disabled || r0.width < 1 || r0.bottom < 0 || r0.top > vh) continue;
    const cx = r0.left + r0.width / 2;
    const cy = r0.top + r0.height / 2;
    const reach = (dx, dy) => {
      const t = document.elementFromPoint(cx + dx, cy + dy);
      return !!t && (t === el || el.contains(t) || (t.tagName === 'LABEL' && t.contains(el)));
    };
    if (!reach(0, 0)) continue;
    let w = 0;
    let h = 0;
    for (let d = 1; d <= 40; d++) { if (reach(d - 0.5, 0) && reach(-(d - 0.5), 0)) w = 2 * d; else break; }
    for (let d = 1; d <= 40; d++) { if (reach(0, d - 0.5) && reach(0, -(d - 0.5))) h = 2 * d; else break; }
    if (w < 43.5 || h < 43.5) small.push(`${w}x${h} "${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 26)}" .${el.className.toString().slice(0, 26)}`);
  }
  const de = document.documentElement;
  return { missing: false, small, scroll: de.scrollHeight > vh + 1 || de.scrollWidth > window.innerWidth + 1 };
}, rootSel);

const browser = await launch();
for (const [w, h] of sizes) {
  const id = `${w}x${h}`;
  const portrait = h > w;
  const { page, room } = await heroTurnScene(browser, { w, h, dpr: 2 });
  const openers = portrait
    ? [['menu', '[data-qa="menu"]'], ['ranking', '[data-qa="ranking"]']]
    : [['ledger', '[aria-label="Menü öffnen"], [data-qa="menu"]'], ['ranking', '[data-qa="ranking"], [aria-label="Rangliste öffnen"]']];
  for (const [name, sel] of openers) {
    const opener = page.locator(sel).first();
    if (!(await opener.isVisible().catch(() => false))) {
      console.log(`${id} ${name}: no opener here`);
      continue;
    }
    await opener.tap();
    await settle(page, 600);
    const rootSel = '.kyoto-drawer-panel, .m-sheet, [data-qa="ranking-sheet"], [role="dialog"]';
    const a = await audit(page, rootSel);
    await shot(page, `overlays/${id}-${name}`);
    check(!a.missing, `${id} ${name} opens`);
    check(a.small.length === 0, `${id} ${name}: all targets >= 44px${a.small.length ? '\n     ' + a.small.join('\n     ') : ''}`);
    check(!a.scroll, `${id} ${name}: the page itself does not scroll`);
    // Close with the sheet's own close button, focus goes back to the opener.
    const close = page.locator(`:is(${rootSel}) :is([aria-label*="schließen" i], [aria-label*="Schließen"], .kyoto-drawer-close)`).first();
    if (await close.isVisible().catch(() => false)) await close.tap();
    else await page.keyboard.press('Escape');
    await settle(page, 600);
    const back = await page.evaluate((sel) => {
      const o = document.querySelector(sel);
      return !!o && (document.activeElement === o || o.contains(document.activeElement));
    }, sel);
    const stillOpen = await page.locator(rootSel).first().isVisible().catch(() => false);
    check(!stillOpen, `${id} ${name} closes`);
    check(back, `${id} ${name}: focus is back on its button`);
  }
  check(room.actions().length === 0, `${id} menus send no game action`);
  check(page.errors.length === 0, `${id} no page errors ${page.errors.slice(0, 2)}`);
  await page.context().close();
}
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall overlay checks passed');
process.exit(fails.length ? 1 : 0);
