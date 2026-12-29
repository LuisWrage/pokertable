/**
 * The window of a player at the table, large with all numbers and small for a guest, and the one with friends to invite: from every stool it is whole on the screen and leaves the own cards, the
 * buttons and the status line free, it closes in every way there is, and the table goes on under it.
 *   node scripts/qa/player-window.mjs [WxH,...]
 */
import { launch, openPage, MockRoom, BASE, raiseThenFold, settle, shot } from './harness.mjs';
import { FRIENDS, mockSocial, NOBODY } from './social-mock.mjs';

const sizes = (process.argv[2] ?? '393x702,844x390,1440x900').split(',').map((s) => s.split('x').map(Number));
const WINDOW = '[data-qa="player-window"]';
const NEEDED = '[data-hero-cards] .kyoto-pcard, .pt-cards--hero .kyoto-pcard, [data-qa="action-dock"] button, .kyoto-action-dock, .kyoto-col, .kyoto-turn-text';
/** What a window lies on that has to stay free, in words. */
const inTheWay = ([win, needed]) => {
  const a = document.querySelector(win).getBoundingClientRect();
  const out = [];
  if (a.left < 4 || a.top < 4 || a.right > innerWidth - 4 || a.bottom > innerHeight - 4) out.push('runs over the edge');
  for (const el of document.querySelectorAll(needed)) {
    const b = el.getBoundingClientRect();
    const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (x > 2 && y > 2) out.push(`covers ${el.className || el.dataset.qa} by ${Math.round(x)}x${Math.round(y)}`);
  }
  return out;
};
let failed = 0;
const check = (ok, what) => {
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
};

const browser = await launch();
for (const [w, h] of sizes) {
  const id = `${w}x${h}`;
  const page = await openPage(browser, { w, h });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const room = await new MockRoom({ seats: 9 }).init();
  await room.attach(page);
  let guest = false;
  const live = await mockSocial(page, { state: { ...NOBODY, friends: FRIENDS }, profile: () => (guest ? { kind: 'guest', career: null, rp: null, league: null, here: { hands: 12, won: 2 } } : { here: { hands: 34, won: 8 } }) });
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForSelector('[data-qa="seat"], [data-qa="portrait-table"], .kyoto-stage:not([data-bare])');
  await room.fill(0);
  await room.seatHero(0);
  await room.start();
  await room.runTo(0, raiseThenFold(25));
  await settle(page, 1500);
  const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  const press = (target) => (touch ? target.tap() : target.click());
  const windows = () => page.locator(WINDOW).count();

  const stools = page.locator('[data-qa="seat"]:not(.is-hero)');
  const fromEveryStool = async (shown) => {
    const wrong = [];
    for (let i = 0; i < (await stools.count()); i++) {
      // Through the handler: with the window open some stools lie behind it, as they do for a person.
      await stools.nth(i).evaluate((el) => el.click());
      await page.locator(`${WINDOW}.is-placed ${shown}`).waitFor({ timeout: 4000 });
      await page.waitForTimeout(280);
      wrong.push(...(await page.evaluate(inTheWay, [WINDOW, NEEDED])).map((what) => `stool ${i}: ${what}`));
    }
    return [...new Set(wrong)].join('; ');
  };
  const large = await fromEveryStool('.pw-best strong:not(:empty)');
  check(!large, `${id}: whole and out of the way from all ${await stools.count()} stools ${large}`);

  await press(page.locator('[data-qa="player-close"]'));
  await settle(page, 120);
  check((await windows()) === 0, `${id}: the X closes it`);
  await press(stools.nth(3));
  await settle(page, 450);
  await page.keyboard.press('Escape');
  await settle(page, 120);
  check((await windows()) === 0, `${id}: Escape closes it`);
  await press(stools.nth(3));
  await settle(page, 100);
  check((await windows()) === 1, `${id}: a tap opens it`);
  await settle(page, 400);
  const asked = live.posts.length;
  await press(page.locator('[data-qa="friend-add"]'));
  await settle(page, 200);
  check(live.posts.length === asked + 1 && live.posts.at(-1)[0] === 'friends/request', `${id}: the green button asks for a friendship`);
  await page.keyboard.press('Escape');
  await press(page.locator('[data-opens-invite]').first());
  await settle(page, 400);
  const invites = await page.evaluate(inTheWay, ['[data-qa="invite-friends"]', NEEDED]);
  check(!invites.length, `${id}: friends to invite leave the same things free ${invites.join('; ')}`);
  await shot(page, `player-window/${id}-invite`);
  await page.keyboard.press('Escape');
  await settle(page, 120);
  check((await page.locator('[data-qa="invite-friends"]').count()) === 0, `${id}: Escape closes them`);
  guest = true;
  const small = await fromEveryStool('.pw-text');
  check(!small, `${id}: so does the small window of a guest ${small}`);
  await press(page.locator('[data-qa="player-close"]'));
  await press(stools.nth(3));
  await settle(page, 450);
  const fold = page.getByRole('button', { name: /^Fold/ }).first();
  await press(fold);
  await settle(page, 500);
  check((await windows()) === 0 && room.sent.some((m) => m.type === 'game:action' && m.action === 'fold'), `${id}: a tap on Fold closes it and folds`);
  check(!errors.length, `${id}: no page errors ${errors.join('; ')}`);
  await page.context().close();
}
await browser.close();
console.log(failed ? `\n${failed} FAILED` : '\nall fine');
process.exit(failed ? 1 : 0);
