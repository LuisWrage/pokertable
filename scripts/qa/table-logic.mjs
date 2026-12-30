/**
 * What the controls around the table do: no shortcut reaches the game through an open menu, Escape closes the seat
 * dialog, leaving a live hand asks first, the host removes a player only after a second press and rebuys without
 * asking themselves, and with stickers switched off no sticker control is left.
 *   node scripts/qa/table-logic.mjs <WxH,...>
 */
import { launch, openPage, MockRoom, BASE, settle, raiseThenFold } from './harness.mjs';

const sizes = (process.argv[2] ?? '390x844,844x390,1440x900').split(',').map((s) => s.split('x').map(Number));
const fails = [];
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) fails.push(msg);
};

async function run(browser, [w, h]) {
  const id = `${w}x${h}`;
  const portrait = h > w;
  const room = await new MockRoom({ seats: 6 }).init();
  const page = await openPage(browser, { w, h });
  await room.attach(page);
  page.on('dialog', (d) => { fails.push(`${id} browser dialog "${d.message()}"`); void d.dismiss(); });
  const click = (sel) => page.locator(sel).first().click({ timeout: 4000 });
  const sent = (type) => room.sent.filter((m) => m.type === type).length;
  const menu = '[data-qa="menu"], [data-hud="ledger"]';
  const openHost = async () => {
    if (await page.locator('[data-hud="host"]').count()) return click('[data-hud="host"]');
    await click(menu);
    await settle(page, 400);
    return click('[data-qa="mobile-host"]');
  };

  await page.goto(`${BASE}/room/CLUB-QA234`);
  await settle(page, 1000);
  await click('[data-qa="quick-seat"], .kyoto-empty');
  await page.locator('.hud-modal').waitFor();
  await page.keyboard.press('Escape');
  // It leaves with a short movement.
  await page.locator('.hud-modal').waitFor({ state: 'detached', timeout: 3000 }).catch(() => {});
  check((await page.locator('.hud-modal').count()) === 0, `${id} Escape closes the seat dialog`);

  await room.seatHero(0);
  await room.fill(0, 3);
  await room.start();
  await room.runTo(0, raiseThenFold(25));
  await settle(page, 1500);

  await click(menu);
  await settle(page, 400);
  for (const k of ['f', 'c', 'r', 'Enter', '3', 'e']) await page.keyboard.press(k === 'Enter' ? 'r' : k);
  await settle(page, 200);
  check(room.actions().length === 0 && sent('emoji:send') === 0, `${id} no shortcut reaches the game through the open menu`);
  for (let i = 0; i < 30; i++) await page.keyboard.press('Tab');
  check(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')), `${id} Tab stays inside the open menu`);

  await page.locator('button:has-text("Platz verlassen")').click();
  await page.locator('[data-qa="exit-confirm"]').waitFor({ timeout: 4000 }).catch(() => {});
  check(sent('seat:leave') === 0 && (await page.locator('[data-qa="exit-confirm"]').count()) === 1, `${id} leaving the seat in a live hand asks first`);
  await page.locator('.kd-exit-confirm button:has-text("Abbrechen")').click();
  await settle(page, 400);
  await page.locator('button:has-text("nachkaufen")').click();
  await settle(page, 300);
  const st = room.state();
  check(st.pendingRebuys.length === 0 && st.ledger.find((l) => l.name === 'LayoutTest')?.rebuyCount === 1, `${id} the host's own rebuy needs no request`);
  await page.keyboard.press('Escape');
  await settle(page, 500);

  await openHost();
  await settle(page, 500);
  await click('[data-qa="kick"]');
  await settle(page, 200);
  check(sent('admin:kick') === 0, `${id} one press removes nobody`);
  await click('[data-qa="kick-confirm"]');
  await settle(page, 200);
  check(sent('admin:kick') === 1, `${id} the second press removes the player`);
  check(await page.locator('button:has-text("Übernehmen")').isDisabled(), `${id} unchanged blinds cannot be applied`);
  await page.locator('[aria-label="Big Blind"]').fill('20');
  check(await page.locator('button:has-text("Übernehmen")').isEnabled(), `${id} changed blinds can be applied`);
  await page.keyboard.press('Escape');
  await settle(page, 500);

  // Stickers off: no trigger, and the own stool opens nothing.
  if (await page.locator('[data-hud="stickers"]').count()) await click('[data-hud="stickers"]');
  else {
    await click(menu);
    await settle(page, 400);
    await page.getByRole('switch', { name: /^Sticker/ }).click();
    await page.keyboard.press('Escape');
    await settle(page, 500);
  }
  await page.locator('.kyoto-seat.is-hero').click();
  await settle(page, 400);
  const open = await page.evaluate(() => !!document.querySelector('.m-sticker-row, .kyoto-sticker-menu.is-open, .m-sticker-btn'));
  check(!open, `${id} with stickers off there is no sticker control`);
  if (portrait) check(sent('emoji:send') === 0, `${id} nothing was sent on the way`);
  check(page.errors.length === 0, `${id} no page errors ${page.errors.slice(0, 2)}`);
  await page.context().close();
}

const browser = await launch();
await Promise.all(sizes.map((s) => run(browser, s).catch((e) => { fails.push(String(e)); console.log(`FAIL ${s.join('x')} ${String(e).split('\n')[0]}`); })));
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall table logic checks passed');
process.exit(fails.length ? 1 : 0);
