/**
 * The own win after an opponent's: every frame of the second hand is watched, and at no moment may a red frame or a red
 * name of a hand show up; the own hand is named in green. The first hand has to bring red frame and red name.
 *   node scripts/qa/own-win.mjs <WxH,...>
 */
import { launch, openPage, MockRoom, BASE, defaultPolicy, riggedDeck, settle } from './harness.mjs';

const sizes = (process.argv[2] ?? '393x852,1440x900').split(',').map((s) => s.split('x').map(Number));
const BOARD = ['9H', '8H', '4H', 'TS', 'TC'];
const FLUSH = ['AH', '3H'];
const PAIR = ['KD', 'QC'];
const THIRD = ['3D', '3C'];

/** Notes per hand how many frames showed the red frame, the red name and the green name of the own hand. */
const WATCH = () => {
  window.seen = { red: 0, name: 0, own: 0, frames: 0 };
  const look = () => {
    window.seen.frames += 1;
    if (document.querySelector('.is-sd-opp, .is-sd-both')) window.seen.red += 1;
    if (document.querySelector('[data-qa="winning-hand"]:not(.is-own)')) window.seen.name += 1;
    if (document.querySelector('[data-qa="winning-hand"].is-own')) window.seen.own += 1;
    requestAnimationFrame(look);
  };
  look();
};

const browser = await launch();
const fails = [];
async function play([w, h]) {
  // Dealt from the seat after the button on: 1, 2, 0 in the first hand and 2, 0, 1 in the second.
  const decks = [riggedDeck([FLUSH, THIRD, PAIR], BOARD), riggedDeck([THIRD, FLUSH, PAIR], BOARD)];
  // The result stays long enough for a busy computer to show it.
  const room = await new MockRoom({ seats: 3, decks, timings: { showdownHoldMs: 9000, showWindowMs: 9000 } }).init();
  const page = await openPage(browser, { w, h });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForSelector('.kyoto-stage', { timeout: 15000 });
  await room.fill(0);
  await room.seatHero(0);
  await settle(page, 300);
  await room.start();
  await page.evaluate(WATCH);
  const said = [];
  for (const winner of [1, 0]) {
    const handId = room.state().handId;
    for (let step = 0; step < 40 && room.state().activeSeatIndex !== null; step++) {
      const st = room.state();
      const seat = st.seats[st.activeSeatIndex];
      const [action] = defaultPolicy(st, seat);
      if (seat.seatIndex === 0) await room.table.handleMessage(room.pageConnId, { type: 'game:action', handId, actionSeq: st.actionSeq, action });
      else await room.npcAct(seat.seatIndex, action);
    }
    const paid = room.state().lastHandLog?.winners.map((x) => x.playerId);
    if (paid?.join() !== room.state().seats[winner].playerId) said.push(`the cards should let seat ${winner} win`);
    await page.locator('[data-qa="winner"]').first().waitFor({ timeout: 20000 });
    await settle(page, 1200);
    const { red, name, own, frames } = await page.evaluate(() => window.seen);
    if (winner ? !red || !name || own : red || name || !own) said.push(`seat ${winner} wins: red in ${red}, a red name in ${name}, a green one in ${own} of ${frames} frames`);
    if (winner) {
      for (const end = Date.now() + 15000; room.state().handId === handId && Date.now() < end; ) { await room.advance(500); await page.waitForTimeout(100); }
      // The marks of the hand before are gone before the count starts again.
      await page.waitForFunction(() => !document.querySelector('.is-sd-opp, .is-sd-both, [data-qa="winning-hand"]'), null, { timeout: 5000 });
      await page.evaluate(() => Object.assign(window.seen, { red: 0, name: 0, own: 0, frames: 0 }));
    }
  }
  said.push(...page.errors);
  console.log(`${said.length ? 'FAIL' : 'ok  '} ${w}x${h}${said.map((s) => `\n     ${s}`).join('')}`);
  if (said.length) fails.push(`${w}x${h}`);
  await page.context().close();
  room.table.dispose?.();
}
await Promise.all(sizes.map(play));
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok');
process.exit(fails.length ? 1 : 0);
