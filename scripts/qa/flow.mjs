/**
 * One full hand through the real UI: spectator -> seat -> preflop -> flop -> turn -> river -> showdown -> next hand.
 * Every station is measured (covered cards, clipped values, hit areas) and photographed.
 *   node scripts/qa/flow.mjs <WxH,...> [seats] [tag]
 */
import { launch, openPage, MockRoom, BASE, settle, shot, measure, defaultPolicy } from './harness.mjs';

const sizes = (process.argv[2] ?? '393x852').split(',').map((s) => s.split('x').map(Number));
const seats = Number(process.argv[3] ?? 6);
const tag = process.argv[4] ?? 'flow';
const all = [];
const browser = await launch();

for (const [w, h] of sizes) {
  const id = `${seats}max-${w}x${h}`;
  const room = await new MockRoom({ seats }).init();
  const page = await openPage(browser, { w, h, dpr: 2 });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForFunction(() => !!document.querySelector('[data-qa="portrait-table"], .kyoto-stage:not([data-bare])'), null, { timeout: 15000 });
  // One seat stays free next to the hero's so the spectator sees an empty stool.
  await room.fill(0, seats - 2);
  await settle(page, 900);
  const station = async (name, opts) => {
    await settle(page, 500);
    const m = await measure(page, opts);
    await shot(page, `${tag}/${id}-${name}`);
    all.push({ id, name, layout: m.layout, problems: m.problems });
    console.log(`${id} ${name} [${m.layout}] ${m.problems.length ? 'PROBLEMS\n  ' + m.problems.join('\n  ') : 'ok'}`);
  };
  await station('1-spectator');

  // Sit down through the UI.
  const quick = page.locator('[data-qa="quick-seat"]');
  if (await quick.isVisible().catch(() => false)) await quick.tap();
  else await page.locator('.kyoto-empty').first().click();
  await page.waitForTimeout(500);
  const name = page.locator('.hud-modal input.hud-field').first();
  if (await name.isVisible().catch(() => false)) {
    await name.pressSequentially('LayoutTest');
    await settle(page, 200);
    await shot(page, `${tag}/${id}-2-join-dialog`);
    await page.locator('.hud-modal button[type="submit"]').tap();
  }
  await page.waitForTimeout(600);
  const hero = room.state().seats.find((s) => s && s.name === 'LayoutTest');
  if (!hero) {
    console.log(`${id} seat via UI FAILED`);
    all.push({ id, name: 'seat', problems: ['hero could not sit down through the UI'] });
    await page.context().close();
    continue;
  }
  const H = hero.seatIndex;
  await station('3-seated-waiting');

  await room.start();
  await room.runTo(H, defaultPolicy);
  await settle(page, 1500);
  await station('4-preflop-turn');
  const act = async (sel) => {
    const b = page.locator(sel).first();
    await b.tap();
    await page.waitForTimeout(350);
  };
  await act('[data-action="call"], [data-action="check"]');
  for (const street of ['flop', 'turn', 'river']) {
    await room.runTo(H, defaultPolicy);
    await settle(page, 1300);
    if (room.state().street !== street) console.log(`${id} expected ${street}, got ${room.state().street}`);
    await station(`5-${street}`);
    if (room.state().activeSeatIndex === H) await act('[data-action="check"], [data-action="call"]');
  }
  await room.runTo(H, defaultPolicy);
  await settle(page, 1700);
  await station('6-showdown', { hudTargets: false });
  // The next hand starts by itself after the showdown hold.
  await page.waitForTimeout(5200);
  await room.runTo(H, defaultPolicy);
  await settle(page, 1500);
  const st = room.state();
  await station(`7-next-hand-${st.activeSeatIndex === H ? 'turn' : 'wait'}`);
  const sentTypes = room.actions().map((a) => a.action).join(',');
  console.log(`${id} hero actions: ${sentTypes}; hand ${st.handNumber ?? ''} errors ${page.errors.slice(0, 3)}`);
  if (page.errors.length) all.push({ id, name: 'errors', problems: page.errors.slice(0, 3) });
  await page.context().close();
}
await browser.close();
const bad = all.filter((s) => s.problems.length);
console.log(`\n${all.length} stations, ${bad.length} with problems`);
process.exit(bad.length ? 1 : 0);
