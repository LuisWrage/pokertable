/**
 * Competitive lobby with the matchmaker (mocked /api/match/*, Chromium emulation only, not real iOS):
 *  - the two choices and the honest status line at every size, without text collisions;
 *  - matchmaking off (404): no choice row, the old "own fresh room" flow;
 *  - matchmaking does not answer (500): nobody is seated and nothing is paid, the player can try again;
 *  - "reserved": the join intent carries the reservation and the browser goes to that room;
 *  - "waiting": status + cancel, cancel reaches the directory.
 *   node scripts/qa/lobby-match.mjs [WxH,...]
 */
import { launch, openPage, BASE, settle, shot } from './harness.mjs';
import { textAudit } from './text-audit.mjs';

const DEFAULT = '393x660,734x343,360x740,375x667,667x375,393x852,852x393,402x874,874x402,440x956,956x440,1440x900';
const sizes = (process.argv[2] ?? DEFAULT).split(',').map((s) => s.split('x').map(Number));
const fails = [];
const check = (ok, id, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${id} ${msg}`);
  if (!ok) fails.push(`${id} ${msg}`);
};

const LISTING = {
  tables: [{ roomCode: 'COMP-AIZOME-MPQ7K2PX', freeSeats: 2, players: 4, humans: 1, avgRating: 1210, waitMs: 0 }],
  freeSeats: 2, existingWaitMs: 0, freshWaitMs: 8000, occupancyPct: 66.67,
};

async function page(browser, w, h, api) {
  const p = await openPage(browser, { w, h, dpr: 2 });
  await p.addInitScript(() => window.localStorage.setItem('pokerclub:name', 'Luis'));
  p.calls = [];
  await p.route('**/api/match/**', async (route) => {
    const url = new URL(route.request().url());
    const body = route.request().postData();
    p.calls.push({ path: url.pathname, body: body ? JSON.parse(body) : null });
    const r = api(url.pathname, body ? JSON.parse(body) : null);
    if (!r) return route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"MATCHMAKING_OFF"}' });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(r) });
  });
  await p.goto(`${BASE}/`);
  await settle(p, 1200);
  const coarse = await p.evaluate(() => matchMedia('(pointer: coarse)').matches);
  p.tapOrClick = (loc) => (coarse ? loc.tap() : loc.click());
  await p.tapOrClick(p.locator('[data-qa="mode-competitive"]'));
  await settle(p, 900);
  return p;
}

const text = (p, qa) => p.locator(`[data-qa="${qa}"]`).first().textContent().then((said) => said.replaceAll('\u00a0', ' ')).catch(() => null);

const browser = await launch();
for (const [w, h] of sizes) {
  const id = `${w}x${h}`;
  const p = await page(browser, w, h, (path) => (path.endsWith('/list') ? LISTING : null));
  check((await p.locator('[data-qa="match-choice"]').count()) === 1, id, 'choice row visible');
  check((await p.locator('[data-qa="match-existing"]').getAttribute('aria-checked')) === 'true', id, 'default = An bestehenden Tisch setzen');
  check((await text(p, 'match-status')) === '2 freie Plätze · sofort', id, `status existing: ${await text(p, 'match-status')}`);
  check(!/Bots/.test(await p.locator('[data-qa="competitive-lobby"]').innerText()), id, 'no bot hint');
  let problems = await p.evaluate(textAudit);
  check(!problems.length, id, `text audit existing ${problems.join(' | ')}`);
  await shot(p, `lobby-match/${id}-existing`);
  await p.tapOrClick(p.locator('[data-qa="match-fresh"]'));
  await settle(p, 300);
  check((await text(p, 'match-status')) === 'Neuer Tisch · erster Gegner ca. 8 s', id, `status fresh: ${await text(p, 'match-status')}`);
  problems = await p.evaluate(textAudit);
  check(!problems.length, id, `text audit fresh ${problems.join(' | ')}`);
  // Touch targets: every match control answers a finger on 44 px of height, also where its stone is lower.
  const small = await p.evaluate(() =>
    matchMedia('(max-width: 900px), (pointer: coarse)').matches
      ? [...document.querySelectorAll('.lc-match button')].filter((b) => {
        b.scrollIntoView({ block: 'center', behavior: 'instant' });
        const r = b.getBoundingClientRect();
        const own = (dy) => b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2 + dy));
        let high = 0;
        for (const way of [-1, 1]) for (let d = 0.5; d < 40 && own(way * d); d += 1) high += 1;
        return high < 43.5;
      }).length
      : 0,
  );
  check(small === 0, id, `touch targets >= 44 px (${small} too small)`);
  // Nothing of the dock leaves the screen.
  const out = await p.evaluate(() => {
    const r = document.querySelector('[data-qa="competitive-start"]')?.getBoundingClientRect();
    return r ? r.bottom > innerHeight + 0.5 || r.right > innerWidth + 0.5 : true;
  });
  check(!out, id, 'CTA inside the viewport');
  await shot(p, `lobby-match/${id}-fresh`);
  check(p.errors.length === 0, id, `no page errors ${p.errors.join(' | ')}`);
  await p.context().close();
}

// Off: the directory is not deployed (404). No choice row; the old flow opens an own room without a reservation.
{
  const p = await page(browser, 393, 852, () => null);
  check((await p.locator('[data-qa="match-choice"]').count()) === 0, 'off', 'no choice row without matchmaker');
  await p.tapOrClick(p.locator('[data-qa="competitive-start"]'));
  await p.waitForURL(/\/room\/COMP-/, { timeout: 5000 }).catch(() => {});
  const url = p.url();
  const intent = await p.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('kyoto_comp_join:')).map((k) => JSON.parse(sessionStorage.getItem(k))));
  check(/\/room\/COMP-[A-Z]+-[A-Z0-9]{5}$/.test(url), 'off', `old room code flow (${url.split('/').pop()})`);
  check(intent.length === 1 && !intent[0].matchReservationId, 'off', 'intent without reservation');
  await p.context().close();
}

// Broken: the directory exists but does not answer. The player stays, keeps the chips, and a later try works.
for (const [w, h] of [[393, 852], [852, 393], [1440, 900]]) {
  let broken = true;
  const p = await page(browser, w, h, (path) =>
    path.endsWith('/list') ? LISTING
      : broken ? { error: 'SERVER_ERROR' }
        : { status: 'reserved', reservationId: 'r-qa-2', roomCode: 'COMP-AIZOME-MPQ7K2PX', seatIndex: 3, expiresAt: Date.now() + 30000, waitMs: 0, fresh: false });
  const id = `broken ${w}x${h}`;
  await p.tapOrClick(p.locator('[data-qa="competitive-start"]'));
  await settle(p, 300);
  check((await text(p, 'match-status'))?.includes('fragen noch einmal'), id, `says that it asks again: ${await text(p, 'match-status')}`);
  await p.waitForTimeout(3600);
  check((await text(p, 'match-status'))?.includes('Such gleich noch einmal'), id, `gives up: ${await text(p, 'match-status')}`);
  check(p.calls.filter((c) => c.path.endsWith('/request')).length === 3, id, 'asked three times');
  check(p.url().endsWith('/'), id, 'stays in the lobby');
  check(!(await p.evaluate(() => JSON.parse(localStorage.getItem('kyoto_competitive_profile_v1') ?? '{}').openSession)), id, 'no buy-in moved');
  const problems = await p.evaluate(textAudit);
  check(!problems.length, id, `text audit ${problems.join(' | ')}`);
  await shot(p, `lobby-match/${w}x${h}-broken`);
  broken = false;
  await p.tapOrClick(p.locator('[data-qa="competitive-start"]'));
  await p.waitForURL(/\/room\/COMP-AIZOME-MPQ7K2PX$/, { timeout: 5000 }).catch(() => {});
  check(p.url().endsWith('/room/COMP-AIZOME-MPQ7K2PX'), id, 'the next try finds a seat');
  await p.context().close();
}

// Reserved: the intent carries the reservation id and the browser goes to the held room.
{
  const p = await page(browser, 393, 852, (path) =>
    path.endsWith('/list') ? LISTING
      : path.endsWith('/request') ? { status: 'reserved', reservationId: 'r-qa-1', roomCode: 'COMP-AIZOME-MPQ7K2PX', seatIndex: 3, expiresAt: Date.now() + 30000, waitMs: 0, fresh: false }
        : { ok: true });
  await p.tapOrClick(p.locator('[data-qa="competitive-start"]'));
  await p.waitForURL(/\/room\/COMP-AIZOME-MPQ7K2PX$/, { timeout: 5000 }).catch(() => {});
  check(p.url().endsWith('/room/COMP-AIZOME-MPQ7K2PX'), 'reserved', 'navigates to the held room');
  const intent = await p.evaluate(() => JSON.parse(sessionStorage.getItem('kyoto_comp_join:COMP-AIZOME-MPQ7K2PX') ?? 'null'));
  check(intent?.matchReservationId === 'r-qa-1', 'reserved', 'intent carries matchReservationId');
  const req = p.calls.filter((c) => c.path.endsWith('/request'));
  check(req.length === 1 && req[0].body.preference === 'existing' && req[0].body.pool === 'practice', 'reserved', 'one request, existing, practice pool');
  await p.context().close();
}

// Waiting: full tables; status with the honest wait, cancel reaches the directory, CTA comes back.
{
  const p = await page(browser, 393, 852, (path) =>
    path.endsWith('/list') ? { ...LISTING, freeSeats: 0, existingWaitMs: 45000, tables: [{ ...LISTING.tables[0], freeSeats: 0, players: 6, waitMs: 45000 }] }
      : path.endsWith('/request') ? { status: 'waiting', roomCode: 'COMP-AIZOME-MPQ7K2PX', waitMs: 45000, reason: 'seat_after_hand' }
        : { ok: true });
  check((await text(p, 'match-status')) === 'Alle Tische voll · Platz nach der Hand ca. 45 s', 'waiting', `listing: ${await text(p, 'match-status')}`);
  await p.tapOrClick(p.locator('[data-qa="competitive-start"]'));
  await settle(p, 400);
  check((await text(p, 'match-status')) === 'Alle Plätze sind belegt. Der nächste gehört dir, Wartezeit ca. 45 s.', 'waiting', `status: ${await text(p, 'match-status')}`);
  check((await p.locator('[data-qa="competitive-start"]').count()) === 0, 'waiting', '"Abbrechen" stands in the place of the main button while waiting');
  check(await p.locator('[data-qa="buyin"]').evaluate((e) => !!e.closest('[inert]')), 'waiting', 'the settings answer nothing while waiting');
  await shot(p, 'lobby-match/393x852-waiting');
  await p.waitForTimeout(3300);
  check(p.calls.filter((c) => c.path.endsWith('/request')).length >= 2, 'waiting', 'asks again every 3 s');
  // Off to another view and back: the search pauses and goes on, still only one of them.
  await p.tapOrClick(p.locator('[data-qa="mode-casual"]'));
  await settle(p, 900);
  const away = p.calls.filter((c) => c.path.endsWith('/request')).length;
  await p.waitForTimeout(3300);
  check(p.calls.filter((c) => c.path.endsWith('/request')).length === away, 'waiting', 'asks nothing while another view is in front');
  await p.tapOrClick(p.locator('[data-qa="mode-competitive"]'));
  await settle(p, 900);
  const back = p.calls.filter((c) => c.path.endsWith('/request')).length;
  await p.waitForTimeout(6400);
  check([2, 3].includes(p.calls.filter((c) => c.path.endsWith('/request')).length - back), 'waiting', 'one search goes on after coming back');
  await p.tapOrClick(p.locator('[data-qa="match-cancel"]'));
  await settle(p, 300);
  check(p.calls.some((c) => c.path.endsWith('/cancel')), 'waiting', 'cancel reaches the directory');
  check(!(await p.locator('[data-qa="competitive-start"]').isDisabled()), 'waiting', 'CTA back after cancel');
  check(p.url().endsWith('/'), 'waiting', 'stays in the lobby');
  await p.context().close();
}

await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall lobby match checks passed');
process.exit(fails.length ? 1 : 0);
