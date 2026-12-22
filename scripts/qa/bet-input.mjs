/**
 * Betting by keyboard and by typing a number (desktop dock): a key that is held down acts once, "1.200" means 1200,
 * Enter sends exactly the amount the button shows, and a number outside the limits is corrected before it is sent.
 * The largest amount of the largest table fits into the field.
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
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall bet input checks passed');
process.exit(fails.length ? 1 : 0);
