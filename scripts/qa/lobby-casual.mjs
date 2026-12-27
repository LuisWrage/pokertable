/**
 * Casual menu, step by step: start, "Tisch erstellen" (folded and with all options), the finished table, "Mit Code
 * beitreten", an invalid and an unknown code, and the longest name in the top line. In every step the text is readable, nothing is
 * cut, the main button stands on the screen without scrolling and no stool lies on a line of the menu.
 *   node scripts/qa/lobby-casual.mjs <WxH,...> [tag]
 */
import { launch, openPage, BASE, settle, shot } from './harness.mjs';
import { textAudit } from './text-audit.mjs';

const sizes = (process.argv[2] ?? '375x667').split(',').map((s) => s.split('x').map(Number));
const tag = process.argv[3] ?? 'lobby-casual';
const fails = [];
const browser = await launch();

/** Runs in the page. `main`: the button that must be reachable at once. */
const stepAudit = ({ main, touch }) => {
  const out = [];
  const dock = document.querySelector('.lc-dock--casual');
  const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const cta = document.querySelector(`[data-qa="${main}"]`);
  const r = cta?.getBoundingClientRect();
  const top = r && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  if (!r || r.top < 0 || r.bottom > innerHeight + 0.5 || !(top === cta || cta.contains(top))) out.push(`${main} is not on the screen`);
  for (const cell of dock.querySelectorAll('.ui-cell, .lc-set-name, .lc-set-summary, .ui-btn')) {
    if (shown(cell) && cell.scrollWidth > cell.clientWidth + 1) out.push(`"${cell.textContent}" is wider than its cell`);
    const list = cell.closest('.lc-set-list')?.getBoundingClientRect();
    if (list && shown(cell) && cell.getBoundingClientRect().right > list.right + 0.5) out.push(`"${cell.textContent}" is cut at the edge of the list`);
  }
  // Of a button in the list only what the list shows.
  const visible = (b) => {
    const { left, right, top, bottom } = b.getBoundingClientRect();
    const list = b.closest('.lc-set-list')?.getBoundingClientRect();
    return { left, right, top: Math.max(top, list?.top ?? top), bottom: Math.min(bottom, list?.bottom ?? bottom) };
  };
  const buttons = [...dock.querySelectorAll('.ui-btn')].filter(shown).map((b) => [b.textContent || b.ariaLabel, visible(b)]).filter(([, r]) => r.bottom > r.top);
  for (const [i, [name, a]] of buttons.entries()) {
    for (const [other, b] of buttons.slice(i + 1)) if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) out.push(`"${name}" runs under "${other}"`);
  }
  if (touch) {
    // What answers a finger counts: a low button reaches further than its lid.
    for (const b of dock.querySelectorAll('button, input')) {
      if (!shown(b) || b.disabled) continue;
      const t = b.getBoundingClientRect();
      const [x, y] = [t.left + t.width / 2, t.top + t.height / 2];
      const own = (px, py) => { const at = document.elementFromPoint(px, py); return !!at && (at === b || b.contains(at) || at.contains(b)); };
      if (!own(x, y)) continue; // scrolled away
      const run = (dx, dy) => { let d = 0; while (d < 60 && own(x + dx * (d + 0.5), y + dy * (d + 0.5))) d += 1; return d; };
      const [wide, high] = [run(1, 0) + run(-1, 0), run(0, 1) + run(0, -1)];
      const list = b.closest('.lc-set-list')?.getBoundingClientRect();
      const cut = list && (t.top < list.top + 6 || t.bottom > list.bottom - 6);
      if (!cut && (wide < 43.5 || high < 43.5)) out.push(`"${b.textContent || b.id}" target ${wide}x${high}`);
    }
  }
  // Clipped rows do not count: only what the list really shows can meet a stool.
  const plane = document.querySelector('.lc-plane');
  if (Number(getComputedStyle(plane).opacity) > 0.1) {
    const d = dock.getBoundingClientRect();
    for (const s of document.querySelectorAll('.lc-stool:not(.is-away)')) {
      const b = s.getBoundingClientRect();
      const over = [Math.min(b.right, d.right) - Math.max(b.left, d.left), Math.min(b.bottom, d.bottom) - Math.max(b.top, d.top)];
      if (Math.min(...over) > 1) out.push(`a stool dips ${over.map(Math.round).join('x')}px into the menu`);
    }
  }
  return out;
};

for (const [w, h] of sizes) {
  const page = await openPage(browser, { w, h, dpr: 2 });
  await page.addInitScript(() => localStorage.setItem('pokerclub:recent-rooms', JSON.stringify([
    { code: 'CASUAL-4F2EEE2A', label: '5 / 10 · 6 Plätze', at: 3 },
    { code: 'CLUB-8K4P9', label: '10 / 20 · 6 Plätze', at: 2 },
    { code: 'CLUB-7HM3T-AB2CDE', label: '50 / 100 · 9 Plätze', at: 1 },
  ])));
  // The server of the tables: keeps the rules it is given, and knows no table nobody opened.
  const opened = new Map();
  await page.route('**/parties/main/CLUB-*', (route) => {
    const room = new URL(route.request().url()).pathname.split('/').at(-1);
    if (route.request().method() === 'POST') opened.set(room, route.request().postDataJSON());
    return route.fulfill({ json: { configured: opened.has(room), seatsTaken: 0 } });
  });
  await page.goto(`${BASE}/`);
  await settle(page, 1500);
  const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  const qa = (name) => page.locator(`[data-qa="${name}"]`);
  const hit = (loc) => (touch ? loc.tap() : loc.click());
  const station = async (name, extra = []) => {
    const problems = [...(await page.evaluate(textAudit)), ...extra];
    const id = `${w}x${h}-${name}`;
    await shot(page, `${tag}/${id}`);
    console.log(`${problems.length ? 'FAIL' : 'ok  '} ${id} ${problems.join(' | ')}`);
    if (problems.length) fails.push(id);
  };
  const step = async (name, main, extra = []) => {
    await settle(page, 700);
    await station(name, [...(await page.evaluate(stepAudit, { main, touch })), ...extra]);
  };
  const expect = (ok, text) => (ok ? [] : [text]);

  await step('entry', 'casual-public');

  await hit(qa('casual-create-open'));
  await step('create', 'casual-create');
  await hit(qa('access-public'));
  await hit(page.getByRole('radio', { name: '50/100' }));
  await hit(page.getByRole('radio', { name: '9', exact: true }));
  await hit(qa('stack-more'));
  await step('create-9-public', 'casual-create', [
    ...expect((await qa('stack-value').textContent()) === '15.000', 'start stack is not 150 x 100'),
    ...expect((await qa('lobby-stage').getAttribute('data-stage-signet')) === 'Casual · 50/100', 'the table does not show the blinds'),
    ...expect((await page.locator('.lc-stool:not(.is-away)').count()) === 9, 'the table does not show the seats'),
  ]);
  await hit(qa('access-private'));
  await hit(qa('setup-more'));
  await settle(page, 700);
  const inSight = await page.locator('#setup-pw').evaluate((field) => field.getBoundingClientRect().bottom <= field.closest('.lc-set-list').getBoundingClientRect().bottom);
  await page.locator('#setup-pw').fill('geheim');
  await step('options', 'casual-create', expect(inSight, 'the opened options stay below the edge of the list'));
  await hit(qa('casual-create'));
  await qa('casual-enter').waitFor();
  const rules = opened.get(await qa('created-code').textContent());
  await step('ready', 'casual-enter', expect(rules?.pw === 'geheim' && rules.stack === 15000 && rules.seats === 9, `the table got other rules: ${JSON.stringify(rules)}`));

  await hit(qa('setup-back'));
  await hit(qa('setup-back'));
  await hit(qa('casual-join-open'));
  const recent = await page.locator('.lc-recent-row').allTextContents();
  await step('join', 'casual-join', expect(recent.length === 3 && !recent.some((t) => t.includes('CASUAL')), `recent tables: ${recent.join(', ')}`));
  const join = page.locator('#lobby-join');
  await join.fill('XY');
  await join.press('Enter');
  const errorProblems = () => page.evaluate(() => {
    const err = document.querySelector('[data-qa="join-error"]');
    if (!err) return ['no error shown'];
    const r = err.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + 10, r.top + r.height / 2);
    const out = top && err.contains(top) ? [] : ['the error is not visible'];
    for (const n of err.querySelectorAll('.lc-num')) if (n.getClientRects().length > 1) out.push(`"${n.textContent}" breaks apart`);
    return out;
  });
  await step('bad-code', 'casual-join', await errorProblems());
  // A code nobody opened a table with: said here, not discovered at an empty table. A table played last can be gone too.
  const saysUnknown = async (code) => {
    await settle(page, 500);
    const said = (await qa('join-error').textContent({ timeout: 1000 }).catch(() => '')) ?? '';
    return [
      ...expect(/passt zu keinem Tisch/.test(said) && new URL(page.url()).pathname === '/', `stays silent: "${said}" at ${page.url()}`),
      ...expect((await join.inputValue()) === code, `the field does not show ${code}`),
    ];
  };
  await join.fill('CLUB-ZZZZZ');
  await join.press('Enter');
  await step('unknown-code', 'casual-join', [...(await saysUnknown('CLUB-ZZZZZ')), ...(await errorProblems())]);
  await hit(page.locator('.lc-recent-row').last());
  await step('unknown-recent', 'casual-join', await saysUnknown('CLUB-7HM3T-AB2CDE'));

  // Name edit with the longest name.
  await hit(page.locator('[data-qa="name"]'));
  await settle(page, 300);
  await page.locator('[data-qa="name-edit"]').pressSequentially('Maximilian-Alexander', { delay: 5 });
  await settle(page, 300);
  const nameProblems = await page.evaluate(() => {
    const vw = innerWidth; const out = [];
    const boxes = ['.lc-brand-name', '[data-qa="bankroll"]', '[data-qa="name-edit"]', '.lc-identity-rank'].map((s) => [s, document.querySelector(s)]).filter(([, e]) => e && e.getBoundingClientRect().width > 1 && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden');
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
  if (page.errors.length) { console.log(`FAIL ${w}x${h} page errors ${page.errors.slice(0, 3)}`); fails.push(`${w}x${h}-errors`); }
  await page.context().close();
}
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall casual lobby checks passed');
process.exit(fails.length ? 1 : 0);
