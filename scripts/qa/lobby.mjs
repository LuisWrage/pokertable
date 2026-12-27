/**
 * Lobby on phones: nothing cut off, no page scroll sideways, touch targets, the casual form with timer + password.
 *   node scripts/qa/lobby.mjs <WxH,...> [tag]
 */
import { launch, openPage, BASE, settle, shot } from './harness.mjs';

const sizes = (process.argv[2] ?? '390x844,402x874,844x390').split(',').map((s) => s.split('x').map(Number));
const tag = process.argv[3] ?? 'lobby';
const all = [];
const browser = await launch();
const audit = (page, minTarget) => page.evaluate((minTarget) => {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const out = [];
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 1 && r.height > 1 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05;
  };
  // A shelf one swipes sideways (it snaps along x) carries its rest past the edge.
  const swiped = (el) => { for (let p = el.parentElement; p; p = p.parentElement) if (getComputedStyle(p).scrollSnapType.startsWith('x')) return true; return false; };
  // Text that is clipped by its own box (ellipsis or hidden overflow).
  for (const el of document.querySelectorAll('h1, h2, h3, p, span, label, button, a, input, div')) {
    if (!vis(el) || el.children.length > 0) continue;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > vh) continue;
    const txt = (el.tagName === 'INPUT' ? el.placeholder || el.value : el.textContent || '').trim();
    if (!txt) continue;
    if (el.tagName === 'INPUT') {
      const probe = document.createElement('span');
      probe.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font:${cs.font};letter-spacing:${cs.letterSpacing}`;
      probe.textContent = txt;
      document.body.appendChild(probe);
      const need = probe.getBoundingClientRect().width + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
      probe.remove();
      if (need > r.width + 1) out.push(`input text cut: "${txt.slice(0, 30)}" needs ${Math.round(need)} has ${Math.round(r.width)}`);
    } else if (el.scrollWidth > el.clientWidth + 1 && cs.overflowX !== 'visible') {
      out.push(`text cut: "${txt.slice(0, 30)}" ${el.scrollWidth}>${el.clientWidth} .${el.className.toString().slice(0, 30)}`);
    }
    if ((r.left < -1 || r.right > vw + 1) && !swiped(el)) out.push(`outside the screen: "${txt.slice(0, 30)}" ${Math.round(r.left)}..${Math.round(r.right)} of ${vw}`);
  }
  // Images / previews cut by the screen edge.
  for (const el of document.querySelectorAll('img, svg, canvas, [data-qa="lobby-stage"] *')) {
    if (!vis(el) || el.classList.contains('lc-floor')) continue; // the floor overscans on purpose
    const full = el.getBoundingClientRect();
    // What is drawn counts: an exhibit crops its material picture inside its own frame (overflow hidden) on purpose.
    const r = { left: full.left, right: full.right, top: full.top, bottom: full.bottom, width: full.width };
    for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      if (getComputedStyle(p).overflowX === 'visible') continue;
      const c = p.getBoundingClientRect();
      r.left = Math.max(r.left, c.left); r.right = Math.min(r.right, c.right);
    }
    if (r.width < 24 || r.bottom < 0 || r.top > vh || r.right <= r.left) continue;
    if (r.left < -1 || r.right > vw + 1) out.push(`cut by the screen: <${el.tagName.toLowerCase()} .${el.className.toString().slice(0, 30)}> ${Math.round(r.left)}..${Math.round(r.right)} of ${vw}`);
  }
  for (const el of document.querySelectorAll('button, a[href], input, select, [role="tab"], [role="switch"], [role="button"]')) {
    if (!vis(el) || el.disabled) continue;
    // A long form scrolls: every control is measured where the player would bring it to tap it.
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r0 = el.getBoundingClientRect();
    // What a finger reaches counts (a target may be carried by an enlarged hit area).
    const cx = r0.left + r0.width / 2;
    const cy = r0.top + r0.height / 2;
    const reach = (dx, dy) => {
      const t = document.elementFromPoint(cx + dx, cy + dy);
      return !!t && (t === el || el.contains(t) || t.contains(el) && t.tagName === 'LABEL');
    };
    if (!reach(0, 0)) continue; // covered or scrolled under something: not reachable here at all
    // From the middle to where it stops answering, each way: the text need not sit in the middle of its row.
    const run = (dx, dy) => { let d = 0; while (d < 40 && reach(dx * (d + 0.5), dy * (d + 0.5))) d += 1; return d; };
    const r = { width: run(1, 0) + run(-1, 0), height: run(0, 1) + run(0, -1) };
    if (r.width < minTarget - 0.5 || r.height < minTarget - 0.5) out.push(`target ${Math.round(r.width)}x${Math.round(r.height)}: "${(el.getAttribute('aria-label') || el.textContent || el.placeholder || '').trim().slice(0, 28)}" .${el.className.toString().slice(0, 28)}`);
  }
  const de = document.documentElement;
  if (de.scrollWidth > vw + 1) out.push(`page scrolls sideways: ${de.scrollWidth} in ${vw}`);
  return [...new Set(out)];
}, minTarget);

for (const [w, h] of sizes) {
  const id = `${w}x${h}`;
  const page = await openPage(browser, { w, h, dpr: 2 });
  await page.goto(`${BASE}/`);
  await settle(page, 1800);
  const station = async (name) => {
    const problems = await audit(page, 44);
    await shot(page, `${tag}/${id}-${name}`);
    all.push({ id, name, problems });
    console.log(`${id} ${name} ${problems.length ? 'PROBLEMS\n  ' + problems.join('\n  ') : 'ok'}`);
  };
  await station('1-start');
  await page.locator('[data-qa="casual-create-open"]').click();
  await settle(page, 400);
  const more = page.locator('[data-qa="setup-more"]');
  if (await more.isVisible().catch(() => false)) {
    await more.tap();
    await settle(page, 700);
    await station('2-casual-options');
    await more.tap();
  }
  for (const v of ['competitive', 'rangliste', 'shop']) {
    await page.locator(`[data-qa="mode-${v}"]`).tap();
    await settle(page, 900);
    await station(`3-${v}`);
  }
  console.log(`${id} errors ${page.errors.slice(0, 3)}`);
  await page.context().close();
}
await browser.close();
const bad = all.filter((s) => s.problems.length);
console.log(`\n${all.length} stations, ${bad.length} with problems`);
process.exit(bad.length ? 1 : 0);
