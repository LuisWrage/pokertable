/**
 * Step 2E evidence: the neutral settlement pause notice (settlementError) on phone sizes and desktop.
 * Real server table (party/pokerTable.ts) bridged into the page; the halt itself is covered by vitest, here the
 * state the page receives is patched to the halted shape (isPaused + settlementError, hand complete, no turn).
 *   QA_DIST=$PWD/dist node scripts/qa/settlement-2e.mjs [WxH,...]
 * Screenshots: .claude/qa-screenshots/2e/<size>-<station>.png. Exit code 1 on any failed check.
 */
import { BASE, MockRoom, heroTurnScene, launch, openPage, settle, shot } from './harness.mjs';

const DEFAULT = '375x667,667x375,393x852,852x393,402x874,874x402,440x956,956x440,1440x900';
const sizes = (process.argv[2] ?? DEFAULT).split(',');
const fails = [];
const check = (ok, id, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${id} ${msg}`);
  if (!ok) fails.push(`${id} ${msg}`);
};
const inView = (b, w, h) => !!b && b.x >= 0 && b.y >= 0 && b.x + b.width <= w + 1 && b.y + b.height <= h + 1;
// Halt after the river: full board on the felt, so the notice is measured against real cards.
const halted = (reason) => (s) => ({ ...s, isPaused: true, settlementError: reason, activeSeatIndex: null, turnDeadlineTs: null, nextHandAt: null,
  board: ['AS', 'KD', '9C', '4H', '2S'] });
const TEXT = { storage_error: 'die Abrechnung muss geprüft werden', outbox_full: 'Speicher voll' };

/** Alert visible, in view, readable (topmost at its centre) and covering no board card. */
async function inspect(page, id, w, h, reason, label) {
  const alert = page.locator('[role="alert"]').filter({ hasText: TEXT[reason] });
  check(await alert.count() === 1, id, `${label}: exactly one notice "${TEXT[reason]}"`);
  if (!(await alert.count())) return;
  const p = alert.first();
  const pizza = await page.getByText('Pizzapause', { exact: false }).count();
  check(pizza === 0, id, `${label}: no host "Pizzapause" line next to it (${pizza})`);
  const b = await p.boundingBox();
  check(inView(b, w, h), id, `${label}: notice in view`);
  const r = await p.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    const shown = (c) => { for (let e = c; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false; } return true; };
    const els = [...document.querySelectorAll('.kyoto-slot-card:not(.kyoto-hunt-card), [data-qa="pot"], .kyoto-seat')].filter(shown);
    const cards = els.map((c) => c.getBoundingClientRect()).filter((c) => c.width > 0);
    const hitEls = els.filter((e) => { const c = e.getBoundingClientRect(); return c.width > 0 && c.x < box.right && box.x < c.right && c.y < box.bottom && box.y < c.bottom; });
    const potHit = hitEls.some((e) => e.matches('[data-qa="pot"]'));
    const hits = hitEls.filter((e) => !e.matches('[data-qa="pot"]')).length;
    const which = hitEls.map((e) => e.className.split(' ')[0]).join(',');
    const cs = getComputedStyle(el);
    // The note ignores pointer events by design, so elementFromPoint cannot see it: compare stacking instead.
    const z = (e) => { for (; e; e = e.parentElement) { const v = getComputedStyle(e).zIndex; if (v !== 'auto') return Number(v); } return 0; };
    return { top: !hit || hit === el || el.contains(hit) || z(el) >= z(hit), hits, potHit, which, cards: cards.length, bg: cs.backgroundColor, color: cs.color };
  });
  check(r.top, id, `${label}: notice stacks above what lies under its centre`);
  check(r.hits === 0, id, `${label}: notice covers no board card or seat (${r.which || 'none'})`);
  // Low landscape: the stage has no free band between board and pot plaque. The pot of a halted hand is stale.
  if (r.potHit) console.log(`note ${id} ${label}: notice touches the pot plaque`);
  const actions = await page.evaluate(() => [...document.querySelectorAll('button')]
    .filter((b) => /^(Fold|Call|Raise|Check|Bet|All-In)/.test(b.textContent.trim()) && b.getBoundingClientRect().width > 0 && !b.disabled).length);
  check(actions === 0, id, `${label}: no enabled action buttons (${actions})`);
}

const browser = await launch();
try {
  for (const id of sizes) {
    const [w, h] = id.split('x').map(Number);
    const dpr = w <= 1024 && h <= 1024 ? 3 : 1;

    // 1: private table, seated, hand on the felt, settlement halted.
    const scene = await heroTurnScene(browser, { w, h, dpr });
    try {
      scene.room.patch = halted('storage_error');
      scene.room.resend();
      await settle(scene.page, 700);
      await inspect(scene.page, id, w, h, 'storage_error', 'seated');
      await shot(scene.page, `2e/${id}-1-storage-error`);
      scene.room.patch = halted('outbox_full');
      scene.room.resend();
      await settle(scene.page, 500);
      await inspect(scene.page, id, w, h, 'outbox_full', 'seated');
      await shot(scene.page, `2e/${id}-2-outbox-full`);
      check(scene.page.errors.filter((e) => !/WebSocket|ERR_ABORTED|favicon/.test(e)).length === 0, id, `no page errors ${scene.page.errors.join(' | ')}`);
    } catch (e) {
      check(false, id, `seated scene threw: ${String(e).split('\n')[0]}`);
    } finally {
      await scene.page.context().close();
      scene.room.table.dispose();
    }

    // 2: public casual spectator, outbox full.
    const code = 'CASUAL-QA2E0001';
    const room = await new MockRoom({ roomCode: code, frozen: false, timings: { botThinkMs: 2500, autoStartDelayMs: 900 } }).init();
    const page = await openPage(browser, { w, h, dpr });
    try {
      await room.attach(page);
      await page.route('**/api/match/watch', (route) => route.fulfill({ json: { roomCode: code } }));
      await page.goto(`${BASE}/`);
      await settle(page, 900);
      await page.locator('[data-qa="casual-public"]').click();
      await page.locator('[data-qa="watch-controls"]').waitFor();
      room.patch = halted('outbox_full');
      room.resend();
      await settle(page, 900);
      await inspect(page, id, w, h, 'outbox_full', 'watch');
      const a = await page.locator('[role="alert"]').first().boundingBox();
      const c = await page.locator('[data-qa="watch-controls"]').boundingBox();
      const ov = a && c && a.x < c.x + c.width && c.x < a.x + a.width && a.y < c.y + c.height && c.y < a.y + a.height;
      check(!ov, id, 'watch: notice clear of the watch controls');
      await shot(page, `2e/${id}-3-watch-outbox-full`);
    } catch (e) {
      check(false, id, `watch scene threw: ${String(e).split('\n')[0]}`);
    } finally {
      await page.context().close();
      room.table.dispose();
    }
  }
} finally {
  await browser.close();
}
console.log(fails.length ? `\n${fails.length} FAILED\n${fails.join('\n')}` : '\nall 2E settlement notice checks passed');
process.exit(fails.length ? 1 : 0);
