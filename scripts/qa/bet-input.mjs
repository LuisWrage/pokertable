/**
 * Betting by keyboard and by typing a number (desktop dock): a key that is held down acts once, "1.200" means 1200,
 * Enter sends exactly the amount the button shows, and a number outside the limits is corrected before it is sent.
 * The largest amount of the largest table fits into the field. Yellow is always one button: Call, and from the moment an
 * amount was touched Raise, which shows what it sends.
 *   node scripts/qa/bet-input.mjs <WxH,...>
 */
import { launch, heroTurnScene, raiseThenFold, settle } from './harness.mjs';

const sizes = (process.argv[2] ?? '1440x900,1366x768,1920x1080').split(',').map((s) => s.split('x').map(Number));
const fails = [];
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) fails.push(msg);
};

const browser = await launch();
async function scene(w, h, { sb = 50, bb = 100, stack = 20000, raise = 250 } = {}) {
  const { page, room } = await heroTurnScene(browser, { w, h, touch: false, room: { sb, bb, stack }, policy: raiseThenFold(raise) });
  page.setDefaultTimeout(4000);
  await settle(page, 700);
  return { page, room, field: page.locator('input[aria-label="Betrag"]'), button: page.locator('.kyoto-btn-raise .kyoto-btn-sub') };
}

await Promise.all(sizes.map(async ([w, h]) => {
  const id = `${w}x${h}`;
  {
    const { page, room } = await scene(w, h);
    for (let i = 0; i < 8; i++) await page.keyboard.down('r'); // the browser repeats a held key
    await settle(page, 200);
    check((await page.locator('.kyoto-action-dock.is-armed').count()) === 1, `${id} R opens the raise`);
    check(room.actions().length === 0, `${id} holding R sends nothing`);
    await page.keyboard.up('r');
    await page.keyboard.press('r');
    await settle(page, 200);
    check(room.actions().length === 1, `${id} pressing R again sends the raise`);
    await page.context().close();
  }
  {
    const { page, room, field, button } = await scene(w, h);
    const before = await field.inputValue();
    check((await button.innerText()) === before, `${id} field and button say the same (${before})`);
    await field.click();
    await page.keyboard.type('1.200');
    check((await button.innerText()) === '1.200', `${id} "1.200" is read as 1200 (${await button.innerText()})`);
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('3');
    await page.keyboard.press('Enter');
    await settle(page, 150);
    check(room.actions().length === 0, `${id} an amount below the minimum is not sent`);
    check((await field.inputValue()) === before, `${id} it is corrected in the field (${await field.inputValue()})`);
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('12.500');
    await page.keyboard.press('Enter');
    await settle(page, 200);
    const [action] = room.actions();
    check(action?.amount === 12500 || action?.action?.amount === 12500, `${id} Enter sends 12.500 (${JSON.stringify(action)})`);
    check(page.errors.length === 0, `${id} no page errors ${page.errors.slice(0, 2)}`);
    await page.context().close();
  }
  {
    const { page, field } = await scene(w, h, { sb: 50_000, bb: 100_000, stack: 12_500_000, raise: 1_000_000 });
    await field.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('12.500.000');
    const [text, space] = await field.evaluate((el) => [el.scrollWidth, el.clientWidth]);
    check(text <= space, `${id} the field shows "${await field.inputValue()}" in full (${text} of ${space} px)`);
    await page.context().close();
  }
}));

/** What touches an amount where its controls are always open: on the desktop and in the column of a phone on its side. */
const TOUCHES = {
  'a quick size': (page) => page.locator('[data-preset="p0.75"]').click(),
  plus: (page) => page.locator('.m-step[aria-label="Mehr"]').click(),
  'the field': async (page) => {
    await page.locator('input[aria-label="Betrag"]').click();
    await page.keyboard.type('120');
  },
  'the slider': async (page) => {
    const box = await page.locator('[data-qa="precision-slider"]').boundingBox();
    if (!box) return false; // no slider on a phone on its side
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  },
  'a chip from the own stack': (page) => page.locator('[data-qa="hero-chip-col"]').last().click(),
};
const yellow = (page) => page.locator('.act-keys .ui-btn.is-main').evaluateAll((all) => all.map((b) => b.dataset.action));
for (const [w, h] of [[1440, 900], [852, 393]]) {
  for (const [what, touch] of Object.entries(TOUCHES)) {
    const { page, room } = await heroTurnScene(browser, { w, h, touch: false });
    await settle(page, 500);
    const at = `${w}x${h} ${what}`;
    const first = await yellow(page);
    if ((await touch(page)) === false) { await page.context().close(); continue; }
    await settle(page, 450);
    const label = await page.locator('.kyoto-btn-raise .kyoto-btn-sub').innerText();
    const now = await yellow(page);
    if (label.startsWith('min')) {
      check(`${first}` === 'call' && `${now}` === 'call', `${at}: too little for a raise, so Call stays the yellow one (${now})`);
    } else {
      check(`${first}` === 'call' && now.length === 1 && now[0] !== 'call', `${at}: yellow goes from Call to Raise (${first} -> ${now})`);
      await page.locator('.kyoto-btn-raise').click();
      await settle(page, 300);
      const [sent] = room.actions();
      check(room.actions().length === 1 && String(sent.amount) === label, `${at}: Raise says ${label} and sends ${sent?.amount}`);
    }
    await page.context().close();
  }
  const { page, room } = await heroTurnScene(browser, { w, h, touch: false });
  await page.locator('[data-preset="p0.75"]').click();
  await settle(page, 400);
  await page.locator('.kyoto-btn-call').click();
  await room.runTo(0);
  await settle(page, 1800);
  check(`${await yellow(page)}` === 'check' || `${await yellow(page)}` === 'call', `${w}x${h} the next turn begins at Check or Call again (${await yellow(page)})`);
  await page.context().close();
}

/** Where the buttons of a turn and the switches before it stand: [left, top, right, bottom] of each. */
const placesOf = (page, what) => page.locator(what).evaluateAll((all) => all.map((el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); }));
for (const [w, h, touch] of [[393, 852, true], [360, 740, true], [768, 1024, true], [852, 393, true], [844, 360, true], [1024, 768, true], [1280, 720, false], [1440, 900, false]]) {
  const { page, room } = await heroTurnScene(browser, { w, h, touch });
  const buttons = await placesOf(page, '.act-keys .ui-btn');
  await page.locator('[data-action="call"]').click();
  await page.waitForSelector('[data-qa="pre-actions"]', { timeout: 6000 }).catch(() => {});
  if (!(await page.locator('[data-qa="pre-actions"]').count())) {
    await room.runTo(3, () => ['check', 'call']);
    await page.waitForSelector('[data-qa="pre-actions"]', { timeout: 6000 });
  }
  await settle(page, 400);
  const switches = await placesOf(page, '[data-qa="pre-actions"] button');
  const words = await page.locator('[data-qa="pre-actions"] button').evaluateAll((all) => all.every((b) => b.scrollWidth <= b.clientWidth && b.scrollHeight <= b.clientHeight && parseFloat(getComputedStyle(b).fontSize) >= 13));
  const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 1);
  check(switches.length === 2 && near(switches[0], buttons[0]) && near(switches[1], buttons[1]), `${w}x${h} the switches lie on Fold and Check (${JSON.stringify(switches)} on ${JSON.stringify(buttons.slice(0, 2))})`);
  check(words, `${w}x${h} their words fit, at least 13 high`);
  await page.context().close();
}
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall bet input checks passed');
process.exit(fails.length ? 1 : 0);
