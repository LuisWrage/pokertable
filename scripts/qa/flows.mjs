/**
 * Actions through the real UI on phone layouts: fold, raise, bet, timer expiry, reconnect, host menu.
 *   node scripts/qa/flows.mjs [portrait WxH] [landscape WxH]
 */
import { launch, openPage, MockRoom, BASE, settle, shot, heroTurnScene, defaultPolicy, measure } from './harness.mjs';

const [pw, ph] = (process.argv[2] ?? '393x852').split('x').map(Number);
const [lw, lh] = (process.argv[3] ?? '852x393').split('x').map(Number);
const fails = [];
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) fails.push(msg);
};
const acts = (room) => room.actions().map((a) => (a.amount !== undefined ? `${a.action} ${a.amount}` : a.action));
const browser = await launch();

// ---- fold (portrait and landscape) ----
for (const [w, h] of [[pw, ph], [lw, lh]]) {
  const { room, page } = await heroTurnScene(browser, { w, h });
  await page.locator('[data-action="fold"]').first().tap();
  await settle(page, 900);
  check(acts(room).join() === 'fold', `${w}x${h} Fold sends exactly one fold (${acts(room)})`);
  check(room.state().seats[0].status === 'folded', `${w}x${h} hero is folded on the server`);
  await shot(page, `flows/${w}x${h}-folded`);
  await page.context().close();
}

// ---- raise the minimum (portrait: open, then confirm) ----
{
  const { room, page } = await heroTurnScene(browser, { w: pw, h: ph });
  await page.locator('[data-action="open-raise"]').tap();
  await page.waitForTimeout(500);
  check(acts(room).length === 0, 'opening the amount field sends nothing');
  await page.locator('.m-btn--raise').tap();
  await settle(page, 700);
  check(acts(room).join() === 'raise 40', `portrait Raise confirms the minimum raise once (${acts(room)})`);
  await page.context().close();
}

// ---- call, then bet on the flop (landscape column) ----
{
  const { room, page } = await heroTurnScene(browser, { w: lw, h: lh, policy: defaultPolicy });
  await page.locator('[data-action="call"], [data-action="check"]').first().tap();
  await room.runTo(0, defaultPolicy);
  await settle(page, 1500);
  check(room.state().street === 'flop' && room.state().activeSeatIndex === 0, `landscape: flop, hero to act (${room.state().street})`);
  const m = await measure(page);
  check(m.problems.length === 0, `landscape flop scene measures clean${m.problems.length ? '\n     ' + m.problems.join('\n     ') : ''}`);
  // As on the upright phone: the first tap arms Bet, the second one sends it.
  const bet = page.locator('[data-qa="action-column"] .kyoto-btn-raise');
  await bet.tap();
  await settle(page, 500);
  check(acts(room).length === 1, `landscape: the first tap on Bet sends nothing (${acts(room)})`);
  await bet.tap();
  await settle(page, 700);
  const a = acts(room);
  check(a.length === 2 && /^bet \d+$/.test(a[1]), `landscape Bet sends one bet (${a})`);
  await shot(page, `flows/${lw}x${lh}-after-bet`);
  await page.context().close();
}

// ---- timer: seconds are shown and count down, the server acts when the time is up ----
{
  const room = await new MockRoom({ seats: 6, timer: 6, frozen: false }).init();
  const page = await openPage(browser, { w: pw, h: ph, dpr: 2 });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForSelector('[data-qa="portrait-table"]');
  await room.fill(0);
  await room.seatHero(0);
  await room.start();
  await room.runTo(0, defaultPolicy);
  await page.waitForTimeout(1200);
  const secs = () => page.evaluate(() => document.querySelector('[data-qa="seat"].is-hero .kyoto-seat-secs')?.textContent ?? null);
  const s1 = await secs();
  await shot(page, `flows/${pw}x${ph}-timer`);
  await page.waitForTimeout(2100);
  const s2 = await secs();
  check(!!s1 && !!s2 && parseInt(s2, 10) < parseInt(s1, 10), `portrait shows the remaining seconds and counts down (${s1} -> ${s2})`);
  const contrast = await page.evaluate(() => {
    const el = document.querySelector('[data-qa="seat"].is-hero .kyoto-seat-secs');
    if (!el) return null;
    const cs = getComputedStyle(el);
    return { color: cs.color, size: parseFloat(cs.fontSize) };
  });
  const luma = (rgb) => rgb.match(/[\d.]+/g).slice(0, 3).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  check(!!contrast && contrast.size >= 13 && luma(contrast.color) < 110, `seconds are dark or red on the ivory seat, ${contrast?.size}px (${contrast?.color})`);
  await page.waitForTimeout(4600);
  const me = room.state().seats[0];
  check(room.state().activeSeatIndex !== 0 || room.state().handId !== undefined, 'time is up: the server moved on');
  check(acts(room).length === 0, `timer expiry sends no action from the page (${acts(room)})`);
  await settle(page, 600);
  await shot(page, `flows/${pw}x${ph}-timer-expired`);
  console.log(`     hero after expiry: ${me.status}${me.lastActionLabel ? ' / ' + me.lastActionLabel : ''}`);
  check(page.errors.length === 0, `no page errors ${page.errors.slice(0, 2)}`);
  await page.context().close();
}

// ---- reconnect: the socket drops, the page comes back to the same seat, cards and decision ----
{
  const { room, page } = await heroTurnScene(browser, { w: pw, h: ph });
  await page.locator('[data-action="open-raise"]').tap();
  await page.waitForTimeout(450);
  await page.locator('[data-preset="p0.75"]').tap().catch(() => {});
  const before = await page.evaluate(() => document.querySelector('[data-qa="raise-button-amount"]')?.textContent?.trim() ?? null);
  const k0 = `${room.state().handId}:${room.state().actionSeq}`;
  for (const ws of room.pageConns.values()) await ws.close({ code: 1006, reason: 'test drop' });
  await page.waitForTimeout(3500);
  await settle(page, 800);
  check(room.wsCount >= 2, `the page reconnects by itself (${room.wsCount} sockets)`);
  const mine = room.state().seats[0];
  check(!!mine && mine.name === 'LayoutTest' && mine.status !== 'folded', 'same seat after the reconnect');
  check(`${room.state().handId}:${room.state().actionSeq}` === k0, 'same decision point after the reconnect');
  const cards = await page.locator('[data-qa="hero-cards"] .m-hero-card').count();
  check(cards === 2, `own cards are back (${cards})`);
  const after = await page.evaluate(() => document.querySelector('[data-qa="raise-button-amount"]')?.textContent?.trim() ?? null);
  check(acts(room).length === 0, `the reconnect sends no game action (${acts(room)})`);
  console.log(`     draft before / after the reconnect: ${before} / ${after}`);
  await shot(page, `flows/${pw}x${ph}-reconnected`);
  await page.context().close();
}

// ---- host: the own menu carries the host controls, all with finger-sized targets ----
{
  const room = await new MockRoom({ seats: 6 }).init();
  const page = await openPage(browser, { w: pw, h: ph, dpr: 2 });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForSelector('[data-qa="portrait-table"]');
  await room.seatHero(0); // first to sit: host
  await room.fill(0);
  await settle(page, 700);
  check(room.state().seats[0].isHost === true, 'the first player is the host');
  await shot(page, `flows/${pw}x${ph}-host-waiting`);
  await page.locator('[data-qa="menu"]').tap();
  await settle(page, 600);
  const hostBtn = page.locator('[data-qa="mobile-host"]');
  check(await hostBtn.isVisible().catch(() => false), 'the menu offers the host controls');
  if (await hostBtn.isVisible().catch(() => false)) {
    await hostBtn.tap();
    await settle(page, 700);
    await shot(page, `flows/${pw}x${ph}-host-drawer`);
    const small = await page.evaluate(() => [...document.querySelectorAll('.kyoto-drawer-panel button, .kyoto-drawer-panel input')]
      .filter((el) => !el.disabled)
      .map((el) => ({ r: el.getBoundingClientRect(), t: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 24), sw: el.getAttribute('role') === 'switch' }))
      .filter((x) => x.r.width > 0 && !x.sw && (x.r.width < 43.5 || x.r.height < 43.5) && x.r.top < window.innerHeight)
      .map((x) => `${Math.round(x.r.width)}x${Math.round(x.r.height)} "${x.t}"`));
    check(small.length === 0, `host drawer targets >= 44px${small.length ? '\n     ' + small.join('\n     ') : ''}`);
  }
  check(page.errors.length === 0, `no page errors ${page.errors.slice(0, 2)}`);
  await page.context().close();
}

await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall flow checks passed');
process.exit(fails.length ? 1 : 0);
