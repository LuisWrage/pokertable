/**
 * Runout fix (2B): Deep (seat 2) shoves 4.000, Short (seat 4) calls all-in for 1.000. When betting closes the
 * unmatched 3.000 fly back to Deep once, the pot shows 2.000, no "Side" pot appears, and Deep never gets a WIN.
 * Usage: QA_DIST=$PWD/dist node scripts/qa/uncalled-return.mjs 393x852,1440x900
 */
import assert from 'node:assert/strict';
import { launch, openPage, MockRoom, BASE, riggedDeck, settle, shot } from './harness.mjs';

const browser = await launch();
const sizes = (process.argv[2] ?? '393x852,1440x900').split(',');
const fails = [];
try {
  for (const size of sizes) {
    const [w, h] = size.split('x').map(Number);
    const deck = riggedDeck([['AS', 'AH'], ['KS', 'KH']], ['2C', '7D', '9H', '3S', '5D']);
    const room = await new MockRoom({ seats: 6, stack: 1000, decks: [deck],
      timings: { runoutStepMs: 2500, showdownHoldMs: 10000 } }).init();
    const page = await openPage(browser, { w, h });
    await room.attach(page);
    await page.goto(BASE + '/room/CLUB-QA234');
    await page.waitForSelector('.kyoto-stage', { timeout: 10000 });
    const ids = {};
    await room.seatHero(2, 'Deep'); ids[2] = room.pageConnId;
    const page2 = await openPage(browser, { w, h });
    await room.attach(page2);
    await page2.goto(BASE + '/room/CLUB-QA234');
    await page2.waitForSelector('.kyoto-stage', { timeout: 10000 });
    await room.seatHero(4, 'Short'); ids[4] = room.pageConnId;
    const send = (i, msg) => room.table.handleMessage(ids[i], msg);
    await send(2, { type: 'game:requestRebuy', amount: 3000 });
    await send(2, { type: 'admin:approveRebuy', playerId: room.state().seats[2].playerId, approved: true });
    await send(2, { type: 'admin:startHand' });
    await settle(page2, 600);
    for (const action of ['allin', 'call']) {
      const { activeSeatIndex, handId, actionSeq } = room.state();
      await send(activeSeatIndex, { type: 'game:action', handId, actionSeq, action });
      if (action === 'allin') await page2.waitForTimeout(400);
    }
    const samples = [];
    const t0 = Date.now();
    for (let k = 0; k < 24; k++) {
      samples.push(await page2.evaluate(() => {
        const seats = [...document.querySelectorAll('[data-qa="seat"]')];
        const deep = seats.find(s => /Deep/.test(s.textContent));
        const stage = document.querySelector('.kyoto-stage');
        return {
          text: stage.textContent.replace(/\s+/g, ' '),
          deepStack: deep?.querySelector('.kyoto-player-stack')?.textContent ?? '',
          deepWinner: !!deep?.querySelector('[data-qa="winner"]'),
          flights: document.querySelectorAll('.kyoto-flight').length,
        };
      }).then(r => ({ ms: Date.now() - t0, ...r })));
      if (k === 2 || k === 8) await shot(page2, `uncalled-return/${size}-t${k}`);
      await page2.waitForTimeout(60);
    }
    await shot(page2, `uncalled-return/${size}-end`);
    const side = samples.filter(s => /Side/.test(s.text));
    const stacks = [...new Set(samples.map(s => s.deepStack))];
    console.log(size, JSON.stringify({ stacks, flightsMax: Math.max(...samples.map(s => s.flights)), sideSamples: side.length }));
    try {
      assert.equal(side.length, 0, 'no side pot label during the runout');
      assert.ok(samples.every(s => !s.deepWinner), 'Deep never marked as winner');
      assert.match(samples.at(-1).deepStack.replace(/\D/g, ''), /^3000$/);
      assert.ok(samples.some(s => s.flights > 0), 'chip flights ran');
      assert.deepEqual(room.state().seats[2].stack, 3000);
      assert.equal(room.state().potTotal, 2000);
    } catch (e) { fails.push(size + ': ' + e.message); }
    await page.context().close(); await page2.context().close();
  }
} finally {
  await browser.close();
}
if (fails.length) console.error(fails.join('\n'));
process.exit(fails.length ? 1 : 0);
