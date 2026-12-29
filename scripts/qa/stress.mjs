/**
 * Hard cases on one table: long names, big stacks, BB decimals, several bets, an all-in and side pots, hero on the clock.
 * Then everybody is all-in with every hand shown: the longest pot line lies free between the hands.
 *   node scripts/qa/stress.mjs <WxH,...> [seats] [tag]
 */
import { launch, openPage, MockRoom, BASE, settle, shot, measure } from './harness.mjs';

const sizes = (process.argv[2] ?? '393x852').split(',').map((s) => s.split('x').map(Number));
const seats = Number(process.argv[3] ?? 9);
const tag = process.argv[4] ?? 'stress';
const LONG = ['Maximilian-Alexan', 'Dr. Friederike W', 'xX_RiverRat_Xx99', 'Jo', 'Wolfgang Amadeus', 'Li', 'Bartholomäus K.', 'Ann-Kathrin'];
const STACKS = [1250000, 98765, 12, 404040, 7, 55555, 123456, 999];
const patch = (st) => {
  for (const s of st.seats) {
    if (!s || s.name === 'LayoutTest') continue;
    s.name = LONG[(s.seatIndex - 1 + 8) % 8].slice(0, 16);
    if (s.status !== 'allin') s.stack = STACKS[(s.seatIndex - 1 + 8) % 8];
  }
  const ids = st.seats.filter(Boolean).map((s) => s.playerId);
  st.sidePots = [{ amount: 1035, eligiblePlayerIds: ids.slice(0, 3) }, { amount: 480, eligiblePlayerIds: ids.slice(0, 2) }];
  return st;
};
// UTG raises, the next calls, the third moves all-in, everybody else folds.
const policy = () => {
  let n = 0;
  return (st, seat) => {
    if (st.street !== 'preflop') return st.currentHighBet > seat.currentBet ? ['call'] : ['check'];
    n += 1;
    if (n === 1) return ['raise', 25];
    if (n === 2) return ['call'];
    if (n === 3) return ['raise', seat.stack + seat.currentBet];
    return ['fold'];
  };
};
/** Different stacks, everybody all-in: one side pot after the other, written as "8 Pots 999.999". */
const allInTable = {
  timings: { runoutStepMs: 60000 },
  patch: (st) => {
    if (st.sidePots.length < 2) return st;
    st.sidePots = Array.from({ length: 8 }, () => st.sidePots[0]);
    st.potTotal = 999999;
    return st;
  },
};

const all = [];
const browser = await launch();
for (const [w, h] of sizes) {
  const id = `${seats}max-${w}x${h}`;
  const room = await new MockRoom({ seats, patch }).init();
  const page = await openPage(browser, { w, h, dpr: 2 });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForFunction(() => !!document.querySelector('[data-qa="portrait-table"], .kyoto-stage:not([data-bare])'), null, { timeout: 15000 });
  await room.fill(0);
  await room.seatHero(0);
  await room.start();
  await room.runTo(0, policy());
  await settle(page, 1700);
  const station = async (name) => {
    const m = await measure(page, { hudTargets: w <= 1024 });
    await shot(page, `${tag}/${id}-${name}`);
    all.push({ id, name, problems: m.problems });
    console.log(`${id} ${name} [${m.layout}] ${m.problems.length ? 'PROBLEMS\n  ' + m.problems.join('\n  ') : 'ok'}`);
  };
  await station('chips');
  // Texts that may not be clipped: every bet amount and every stack must show its full value.
  const clipped = await page.evaluate(() =>
    [...document.querySelectorAll('.kyoto-bet-amount, .kyoto-player-stack, [data-qa="pot"]')]
      .filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== 'visible')
      .map((el) => `${el.className.toString().slice(0, 30)}: "${el.textContent.trim()}" ${el.scrollWidth}>${el.clientWidth}`),
  );
  if (clipped.length) {
    all.push({ id, name: 'clipped', problems: clipped });
    console.log(`${id} clipped values:\n  ${clipped.join('\n  ')}`);
  }
  await page.locator('[data-qa="bb-toggle"], .kyoto-hud-toggle').first().click();
  await settle(page, 400);
  await station('bb');
  console.log(`${id} errors ${page.errors.slice(0, 3)}`);
  await page.context().close();

  const shown = await new MockRoom({ seats, stack: 1000, ...allInTable }).init();
  const table = await openPage(browser, { w, h, dpr: 2 });
  await shown.attach(table);
  await table.goto(`${BASE}/room/CLUB-QA234`);
  await table.waitForFunction(() => !!document.querySelector('[data-qa="portrait-table"], .kyoto-stage:not([data-bare])'), null, { timeout: 15000 });
  await shown.fill(0);
  await shown.seatHero(0);
  shown.table.debugServerState().seats.forEach((s, i) => { s.stack = 1000 - i * 90; });
  await shown.start();
  await shown.shoveAll();
  await table.waitForFunction(() => /\d Pots/.test(document.querySelector('[data-qa="pot"]')?.textContent ?? ''), null, { timeout: 15000 });
  await settle(table, 2500);
  const line = await table.evaluate(() => {
    const pot = document.querySelector('[data-qa="pot"]');
    const range = document.createRange();
    range.selectNodeContents(pot);
    const t = range.getBoundingClientRect();
    const hands = [...document.querySelectorAll('.kyoto-stage img.kyoto-card:not([alt=""])')];
    const beside = hands.map((el) => ({ card: el.alt, c: el.getBoundingClientRect() })).filter(({ c }) => Math.min(t.bottom, c.bottom) - Math.max(t.top, c.top) > 3);
    const covered = beside.filter(({ c }) => Math.min(t.right, c.right) - Math.max(t.left, c.left) > 1).map(({ card }) => card);
    const free = Math.min(...beside.filter(({ c }) => c.left > t.left).map(({ c }) => c.left - t.right));
    return { text: pot.innerText.replace(/\s+/g, ' '), hands: hands.length, covered, free };
  });
  await shot(table, `${tag}/${id}-allin`);
  const problems = line.covered.map((card) => `"${line.text}" under ${card} (${line.free.toFixed(1)}px)`);
  if (line.hands < 2 * seats) problems.push(`only ${line.hands} cards are shown`);
  all.push({ id, name: 'allin', problems });
  console.log(`${id} allin ${problems.length ? 'PROBLEMS\n  ' + problems.join('\n  ') : `ok, "${line.text}", ${line.free.toFixed(1)}px to the next hand`}`);
  await table.context().close();
}
await browser.close();
const bad = all.filter((s) => s.problems.length);
console.log(`\n${all.length} stations, ${bad.length} with problems`);
process.exit(bad.length ? 1 : 0);
