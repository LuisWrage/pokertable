/** Same hand on two actual socket clients. Only the short stack wins the contested pot. */
import assert from 'node:assert/strict';
import { launch, openPage, MockRoom, BASE, riggedDeck, settle, shot } from './harness.mjs';

const browser = await launch();
const sizes = (process.argv[2] ?? '393x852,852x393').split(',');
const tag = process.argv[3] ?? 'winner-identity';
const reduced = process.argv.includes('reduce');
try {
  for (const size of sizes) {
    const [w, h] = size.split('x').map(Number);
    const deck = riggedDeck([['AS', 'AH'], ['KS', 'KH']], ['2C', '7D', '9H', '3S', '5D']);
    const room = await new MockRoom({ seats: 6, stack: 1000, decks: [deck],
      timings: { runoutStepMs: 320, showdownHoldMs: 10000 } }).init();
    const pages = [];
    const clients = {};
    for (const index of [2, 4]) {
      const page = await openPage(browser, { w, h, reducedMotion: reduced ? 'reduce' : 'no-preference' });
      pages.push(page);
      await room.attach(page);
      await page.goto(BASE + '/room/CLUB-QA234');
      await page.waitForSelector('.kyoto-stage:not([data-bare])', { timeout: 10000 });
      await room.seatHero(index, index === 2 ? 'Deep' : 'Short');
      clients[index] = room.pageConnId;
    }
    const send = (i, msg) => room.table.handleMessage(clients[i], msg);
    await send(2, { type: 'game:requestRebuy', amount: 3000 });
    await send(2, { type: 'admin:approveRebuy', playerId: room.state().seats[2].playerId, approved: true });
    await send(2, {type: 'admin:startHand'});
    await settle(pages[1], 600);
    for (const action of ['allin', 'call']) {
      const { activeSeatIndex, handId, actionSeq } = room.state();
      await send(activeSeatIndex, { type: 'game:action', handId, actionSeq, action });
      await pages[0].waitForTimeout(200);
    }
    await Promise.all(pages.map(async (page, i) => {
      await page.waitForSelector('[data-qa="winner"]', { timeout: 8500 });
      await page.waitForTimeout(680);
      const read = () => page.evaluate(() => {
        const q = sel => [...document.querySelectorAll(sel)];
        const names = sel => q(sel).map(el => el.closest('[data-qa="seat"]').textContent);
        return { badges: names('[data-qa="winner"]'), rims: names('.kyoto-win-rim'),
          calls: q('[data-kind="win"]').length,
          amounts: q('[data-qa="win-amount"],.kyoto-win-plus').map(el => el.textContent),
          positions: q('[data-qa="winner"]').map(el => el.closest('[data-qa="seat"]').getBoundingClientRect().toJSON()) };
      });
      const result = await read();
      console.log(size, 'hero', i ? 4 : 2, JSON.stringify(result));
      await shot(page, tag + '/' + size + '-seat' + (i ? 4 : 2));
      assert.equal(result.badges.length, 1);
      assert.match(result.badges[0], /Short/);
      assert.equal(result.calls, 1);
      assert.deepEqual(result.amounts.map(v => v.replace(/[^0-9+]/g, '')), ['+1000']);
      assert.equal(result.rims.length, 1);
      assert.match(result.rims[0], /Short/);
      const { x, y, width, height } = result.positions[0];
      assert.ok(x + width / 2 > 0 && x + width / 2 < w);
      assert.equal(y + height / 2 > h * 0.6, i === 1);
    }));
    assert.deepEqual([2, 4].map(i => room.state().seats[i].stack), [3000, 2000]);
    room.resend();
    await pages[1].waitForTimeout(150);
    assert.equal(await pages[1].locator('[data-kind="win"]').count(), 1);
    await pages[1].setViewportSize({ width: h, height: w });
    await settle(pages[1], 300);
    assert.match(await pages[1].locator('[data-qa="seat"].is-winner').innerText(), /Short/);
    await Promise.all(pages.map(p => p.context().close()));
  }
} finally {
  await browser.close();
}
process.exit(0);
