/**
 * What the browser keeps between two server messages must not outlive its moment:
 *   - a pre-action of the last hand never plays in the next one, even when the player opens that hand
 *   node scripts/qa/session-state.mjs [WxH,...]
 */
import { launch, openPage, MockRoom, BASE, settle } from './harness.mjs';

const sizes = (process.argv[2] ?? '393x852,1366x768').split(',').map((s) => s.split('x').map(Number));
const fails = [];
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) fails.push(msg);
};

/** Heads-up: the big blind queues Check / Fold, the opponent folds, and the next hand starts with the hero to act. */
async function preActionEndsWithTheHand(browser, [w, h]) {
  const id = `${w}x${h}`;
  const room = await new MockRoom({ seats: 2, timings: { autoStartDelayMs: 100, showWindowMs: 100 } }).init();
  const page = await openPage(browser, { w, h });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await settle(page, 800);
  await room.fill(0, 1);
  await room.seatHero(0);
  await room.start();
  if (room.state().activeSeatIndex === 0) {
    await room.table.handleMessage(room.pageConnId, { type: 'game:action', handId: room.state().handId, actionSeq: room.state().actionSeq, action: 'fold' });
    await page.waitForFunction(() => document.querySelectorAll('.kyoto-pre button, .m-dock--pre button').length > 0, null, { timeout: 8000 });
  }
  await settle(page, 600);
  const first = room.state().handId;
  await page.locator('.kyoto-pre button, .m-dock--pre button').filter({ hasText: 'Fold' }).first().click();
  await settle(page, 200);
  check(room.actions().length === 0, `${id} the pre-action waits for the own turn`);
  await room.npcAct(1, 'fold');
  for (let i = 0; i < 40 && room.state().handId === first; i++) await page.waitForTimeout(100);
  await settle(page, 1200);
  const st = room.state();
  check(st.handId !== first && st.activeSeatIndex === 0, `${id} the next hand has the hero to act`);
  check(room.actions().length === 0, `${id} nothing of the last hand plays in the next one ${JSON.stringify(room.actions().map((a) => a.action))}`);
  await page.context().close();
}

const browser = await launch();
await Promise.all(sizes.map((s) => preActionEndsWithTheHand(browser, s).catch((e) => check(false, `${s.join('x')} ${String(e).split('\n')[0]}`))));
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall session checks passed');
process.exit(fails.length ? 1 : 0);
