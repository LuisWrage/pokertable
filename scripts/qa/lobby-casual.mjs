/**
 * Casual lobby on small phones: options open, name edit, invalid and unknown room code. Text never lies on text, the error and
 * the retry stay reachable.
 *   node scripts/qa/lobby-casual.mjs <WxH,...> [tag]
 */
import { launch, openPage, BASE, settle, shot } from './harness.mjs';
import { textAudit } from './text-audit.mjs';

const sizes = (process.argv[2] ?? '375x667').split(',').map((s) => s.split('x').map(Number));
const tag = process.argv[3] ?? 'lobby-casual';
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
  await station('entry');
  await hit(page.locator('[data-qa="casual-create-open"]'));
  await settle(page, 400);
  const more = page.locator('.lc-text-btn', { hasText: 'Timer und Passwort' });
  if (await more.count()) {
    await more.scrollIntoViewIfNeeded();
    await hit(more);
    await settle(page, 600);
    await page.evaluate(() => document.querySelector('.lc-dock--casual')?.scrollTo(0, 0));
    await settle(page, 200);
    const gap = await page.evaluate(() => {
      const t = document.querySelector('.lc-pane-title'); const n = document.querySelector('.lc-nav-item.is-active');
      if (!t || !n) return null;
      return t.getBoundingClientRect().top - n.getBoundingClientRect().bottom;
    });
    await station('options', gap !== null && gap < 8 ? [`heading ${Math.round(gap)}px under the tab line`] : []);
  }
  // Name edit with the longest name.
  await hit(page.locator('[data-qa="name"]'));
  await settle(page, 300);
  await page.locator('[data-qa="name-edit"]').pressSequentially('Maximilian-Alexander', { delay: 5 });
  await settle(page, 300);
  const nameProblems = await page.evaluate(() => {
    const vw = innerWidth; const out = [];
    const boxes = ['.lc-brand-name', '[data-qa="bankroll"]', '.lc-coins', '[data-qa="name-edit"]', '.lc-identity-rank'].map((s) => [s, document.querySelector(s)]).filter(([, e]) => e && e.getBoundingClientRect().width > 1 && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden');
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i][1].getBoundingClientRect();
      if (a.left < -0.5 || a.right > vw + 0.5) out.push(`${boxes[i][0]} leaves the screen`);
      for (let j = i + 1; j < boxes.length; j++) {
        const b = boxes[j][1].getBoundingClientRect();
        const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left), oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (ox > 0.5 && oy > 2) out.push(`${boxes[i][0]} on ${boxes[j][0]} (${Math.round(ox)}px)`);
      }
    }
    return out;
  });
  await station('name-edit', nameProblems);
  await page.keyboard.press('Escape');
  await settle(page, 300);
  // Invalid code.
  const join = page.locator('#lobby-join');
  await join.scrollIntoViewIfNeeded();
  await join.fill('XY');
  await join.press('Enter');
  await settle(page, 500);
  const seenProblems = () => page.evaluate(() => {
    const vh = innerHeight; const out = [];
    const err = document.querySelector('.lc-pane--join .lc-error'); const btn = document.querySelector('[data-qa="casual-join"]');
    if (!err) return ['no error shown'];
    const seen = (el, what) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (r.top < 0 || r.bottom > vh + 0.5 || !top || !(top === el || el.contains(top))) out.push(`${what} is not visible (${Math.round(r.top)}..${Math.round(r.bottom)} of ${vh})`);
    };
    seen(err, 'error'); seen(btn, 'Beitreten');
    for (const n of err.querySelectorAll('.lc-num, .lc-nowrap')) if (n.getClientRects().length > 1) out.push(`"${n.textContent}" breaks apart`);
    return out;
  });
  await station('bad-code', await seenProblems());
  // A code nobody opened a table with: said here, not discovered at an empty table.
  await page.route('**/parties/main/CLUB-*', (route) => route.fulfill({ json: { configured: false, seatsTaken: 0 } }));
  await join.fill('CLUB-ZZZZZ');
  await join.press('Enter');
  await settle(page, 500);
  const said = await page.locator('.lc-pane--join .lc-error').innerText().catch(() => '');
  await station('unknown-code', [...(await seenProblems()), ...(/gibt es nicht/.test(said) && new URL(page.url()).pathname === '/' ? [] : [`stays silent: "${said}" at ${page.url()}`])]);
  await page.context().close();
}
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall casual lobby checks passed');
process.exit(fails.length ? 1 : 0);
