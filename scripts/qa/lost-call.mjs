/**
 * "War mein Call richtig?" after a lost hand: Floppy offers it when he is asked, the menu under every such hand. The
 * hero calls a flush draw on the flop and misses.
 *   node scripts/qa/lost-call.mjs [WxH …]
 */
import { BASE, MockRoom, defaultPolicy, launch, openPage, riggedDeck, settle, shot } from './harness.mjs';

const sizes = process.argv.slice(2).length ? process.argv.slice(2) : ['393x852', '360x640', '844x390', '1366x768', '1440x900'];
const browser = await launch();
const ANSWER = /(gewinnst du von dort aus|schlägst du) \d+ von 100 .+ Preis (reichen schon|brauchst du) \d+\.$/;

async function run(size) {
  const [w, h] = size.split('x').map(Number);
  const deck = riggedDeck([['KS', 'KC'], ['8H', '8C'], ['JS', 'TC'], ['5C', '7C'], ['4S', '3S'], ['AD', '9D']], ['KD', '6D', '4H', 'TS', '2C']);
  const room = await new MockRoom({ seats: 6, decks: [deck], timings: { showdownHoldMs: 60000, showWindowMs: 60000 } }).init();
  const page = await openPage(browser, { w, h, dpr: w > 1000 ? 1 : 2 });
  await page.route(/\/api\//, (r) => r.fulfill({ status: 404, json: { error: 'ACCOUNTS_OFF' } }));
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForSelector('.kyoto-stage:not([data-bare])');
  await room.fill(0);
  await room.seatHero(0, 'Luis');
  await room.start();
  const plan = (st, seat) => {
    if (st.street === 'preflop' && seat.seatIndex > 1 && seat.currentBet < st.currentHighBet) return ['fold'];
    return st.street === 'flop' && seat.seatIndex === 1 && !st.currentHighBet ? ['bet', 60] : defaultPolicy(st, seat);
  };
  for (let k = 0; k < 40 && room.state().activeSeatIndex !== null; k++) {
    const st = await room.runTo(0, plan);
    if (st.activeSeatIndex !== 0) break;
    await room.table.handleMessage(room.pageConnId, { type: 'game:action', handId: st.handId, actionSeq: st.actionSeq, action: defaultPolicy(st, st.seats[0])[0] });
  }
  const bad = [];
  const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  const press = async (selector) => { const el = page.locator(selector).first(); await (touch ? el.tap() : el.click()); };
  const outside = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].some((el) => {
    const b = el.getBoundingClientRect();
    return b.left < 0 || b.top < 0 || b.right > innerWidth || b.bottom > innerHeight || el.scrollWidth > el.clientWidth + 1;
  }), sel);
  await page.waitForSelector('[data-qa="winner-line"]', { timeout: 20000 });
  await settle(page, 1500);

  await press('[data-qa="croupier-tap"]');
  await page.waitForSelector('[data-qa="croupier-call"]');
  await settle(page, 900);
  await shot(page, `lost-call/${size}-ask`);
  if (await outside('.croupier-words, .croupier-question')) bad.push('the question runs out of the note');
  await press('[data-qa="croupier-call"]');
  await settle(page, 900);
  await shot(page, `lost-call/${size}-answer`);
  const said = await page.locator('.croupier-words p').last().innerText();
  if (!ANSWER.test(said)) bad.push(`Floppy says "${said}"`);
  if (await outside('.croupier-words')) bad.push('the answer runs off the screen');
  await press('[data-qa="croupier-done"]');
  await settle(page, 500);

  await press('[data-qa="menu"], [aria-label="Abrechnung öffnen"], [aria-label="Menü öffnen"]');
  await press('[data-qa="played-hands"] button');
  await press('[data-qa="call-question"]');
  const tip = page.locator('[data-qa="call-tip"]');
  await tip.scrollIntoViewIfNeeded();
  await settle(page, 900);
  await shot(page, `lost-call/${size}-list`);
  if ((await tip.locator('p').last().innerText()) !== said) bad.push('the menu says something else');
  if (page.errors.some((e) => !/404/.test(e))) bad.push(page.errors[0]);
  console.log(`${bad.length ? 'FAIL' : 'ok  '} ${size}: ${said} ${bad.join(', ')}`);
  return !bad.length;
}

const results = await Promise.all(sizes.map(run));
await browser.close();
process.exit(results.every(Boolean) ? 0 : 1);
