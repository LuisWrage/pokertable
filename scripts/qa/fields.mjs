/**
 * Every field one can type into has at least 16px on a touch screen. Below that an iPhone zooms in when the field gets the
 * focus and stays zoomed afterwards; in the app nobody can zoom out again.
 *   node scripts/qa/fields.mjs [WxH,...]
 */
import { launch, openPage, heroTurnScene, raiseThenFold, MockRoom, BASE, settle } from './harness.mjs';

const sizes = (process.argv[2] ?? '393x852,852x393,956x440,1024x768').split(',').map((s) => s.split('x').map(Number));
const LEAST_PX = 16;
const ROOM = `${BASE}/room/CLUB-QA234`;
const fails = [];

const fields = () => [...document.querySelectorAll('input, textarea')]
  .filter((el) => !['range', 'checkbox', 'radio', 'hidden', 'file'].includes(el.type) && el.checkVisibility())
  .map((el) => ({ name: el.getAttribute('aria-label') ?? (el.id || el.className), px: parseFloat(getComputedStyle(el).fontSize) }));

async function look(page, where, atLeast = 1) {
  const found = await page.evaluate(fields);
  const small = found.filter((f) => f.px < LEAST_PX);
  const ok = found.length >= atLeast && !small.length;
  const line = `${where}: ${found.length} of ${atLeast} expected fields, too small: ${small.map((f) => `${f.name} ${f.px}px`).join(', ') || 'none'}`;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${line}`);
  if (!ok) fails.push(line);
}

const SCREENS = {
  async lobby(browser, size, at) {
    const page = await openPage(browser, size);
    await page.goto(`${BASE}/`);
    await settle(page, 900);
    await page.locator('[data-qa="name"]').tap();
    await look(page, `${at} name in the lobby`);
    await page.keyboard.press('Escape');
    await page.locator('[data-qa="casual-join-open"]').tap();
    await settle(page, 500);
    await look(page, `${at} code of a table`);
    await page.goto(`${BASE}/`);
    await settle(page, 900);
    await page.locator('[data-qa="casual-create-open"]').tap();
    await settle(page, 500);
    await page.locator('[data-qa="start-later"]').tap();
    await page.locator('[data-qa="setup-more"]').tap();
    await settle(page, 500);
    await look(page, `${at} new table`, 2);
    await page.context().close();
  },
  async sitDown(browser, size, at) {
    const page = await openPage(browser, size);
    const room = await new MockRoom({ seats: 6 }).init();
    await room.attach(page);
    await page.addInitScript(() => localStorage.removeItem('pokerclub:name'));
    await page.goto(ROOM);
    await settle(page, 900);
    await page.locator('[data-qa="empty-seat"]:visible').first().tap();
    await settle(page, 500);
    await look(page, `${at} name at the table`);
    await page.context().close();
  },
  async password(browser, size, at) {
    const page = await openPage(browser, size);
    await page.routeWebSocket(/\/parties\/main\//, (ws) => {
      ws.send(JSON.stringify({ type: 'error', code: 'PASSWORD_REQUIRED', message: 'Passwort nötig.' }));
      ws.onMessage(() => {});
    });
    await page.goto(ROOM);
    await settle(page, 900);
    await look(page, `${at} password`);
    await page.context().close();
  },
  async host(browser, size, at) {
    const page = await openPage(browser, size);
    const room = await new MockRoom({ seats: 6 }).init();
    await room.attach(page);
    await page.goto(ROOM);
    await settle(page, 700);
    await room.seatHero(0);
    await settle(page, 700);
    const direct = page.locator('[aria-label="Host-Steuerung öffnen"]');
    if (await direct.isVisible()) await direct.tap();
    else {
      await page.locator('[data-qa="menu"], [aria-label="Menü öffnen"]').first().tap();
      await settle(page, 600);
      await page.locator('[data-qa="mobile-host"]').tap();
    }
    await settle(page, 600);
    await look(page, `${at} blinds`, 2);
    await page.context().close();
  },
  async raise(browser, size, at) {
    const { page } = await heroTurnScene(browser, { ...size, policy: raiseThenFold(25) });
    await settle(page, 700);
    if (!(await page.evaluate(fields)).length) await page.getByRole('button', { name: /^Raise/ }).first().tap();
    await settle(page, 700);
    await look(page, `${at} amount of a raise`, 0); // phones change it with a slider alone
    await page.context().close();
  },
};

const browser = await launch();
await Promise.all(sizes.map(async ([w, h]) => {
  for (const [name, screen] of Object.entries(SCREENS)) {
    await screen(browser, { w, h, touch: true, floppy: 'off' }, `${w}x${h}`).catch((e) => {
      console.log(`FAIL ${w}x${h} ${name}: ${String(e).split('\n')[0]}`);
      fails.push(name);
    });
  }
}));
await browser.close();
console.log(fails.length ? `FAIL ${fails.length}` : 'all fields are large enough');
process.exit(fails.length ? 1 : 0);
