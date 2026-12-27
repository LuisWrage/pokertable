/**
 * Rules of look that only a browser can answer, measured on the finished page: what is a box, what floats, which corner
 * is round, what stands on one edge, what a tap on the own seat does. (DESIGN.md)
 *   node scripts/qa/look.mjs
 */
import { launch, openPage, MockRoom, BASE, settle } from './harness.mjs';

const fails = [];
const check = (where, ok, what) => { if (!ok) fails.push(`${where}: ${what}`); };
const browser = await launch();

/** The floor and the ivory of DESIGN.md 3, as the browser names them. */
const PETROL = 'rgb(29, 87, 82)';
const IVORY = 'rgb(246, 238, 220)';

const SUMMARY = {
  settlement: { roomCode: 'COMP-BASALT-QA234', tierId: 'basalt', reason: 'leave', buyInTotal: 1500, payoutChips: 2380, netChips: 880, activeHandsPlayed: 14, requiredActiveHands: 6, commitmentFulfilled: true, escrowRp: 18, escrowForfeited: 0, rpDeduction: 0, rpDelta: 18, penaltyApplied: false, severity: 'none', strikeCount: 0, newLockDurationMs: 0 },
  rpBefore: 340, rpAfter: 358, bankrollAfter: 10880, lockedUntil: null,
};

async function openLobby(w, h, summary) {
  const page = await openPage(browser, { w, h });
  await page.route('**/api/account/me', (r) => r.fulfill({ status: 404, json: { error: 'ACCOUNTS_OFF' } }));
  await page.route('**/api/match/**', (r) => r.fulfill({ status: 404, json: { error: 'MATCH_OFF' } }));
  await page.addInitScript((s) => {
    localStorage.setItem('kyoto_competitive_profile_v1', JSON.stringify({ playerId: 'qa', displayName: 'Layouttest', rp: 340, sessionsPlayed: 21, handsPlayed: 612, netBbTotal: 88.5 }));
    localStorage.setItem('pokerclub:name', 'Layouttest');
    if (s) sessionStorage.setItem('kyoto_comp_summary', JSON.stringify(s));
  }, summary);
  await page.goto(`${BASE}/`);
  await settle(page, 1200);
  return page;
}

/** Computed look of the first element per selector (pseudo-elements as "selector::before"); null when it is not there. */
const looks = (page, selectors) => page.evaluate((list) => Object.fromEntries(list.map((key) => {
  const [selector, pseudo] = key.split('::');
  const el = document.querySelector(selector);
  if (!el) return [key, null];
  const cs = getComputedStyle(el, pseudo ? `::${pseudo}` : null);
  const r = el.getBoundingClientRect();
  const clear = (c) => c === 'transparent' || /,\s*0\)$/.test(c);
  return [key, {
    box: !clear(cs.backgroundColor) || cs.backgroundImage !== 'none' || cs.boxShadow !== 'none' || ['Top', 'Right', 'Bottom', 'Left'].some((s) => parseFloat(cs[`border${s}Width`]) > 0),
    left: r.left, right: r.right, width: r.width, height: r.height, cssHeight: cs.height, cssWidth: cs.width,
    color: cs.color, background: cs.backgroundColor, radius: parseFloat(cs.borderTopLeftRadius) || 0, shadow: cs.boxShadow,
    font: cs.fontFamily, size: cs.fontSize, weight: cs.fontWeight, gap: cs.columnGap, filter: cs.filter, opacity: cs.opacity, transform: cs.transform, position: cs.position,
  }];
})), selectors);

/** Everything visible that breaks a rule for the whole screen: a corner outside the four sizes of DESIGN.md, glass. */
const strays = (page, root) => page.evaluate(({ selector, CORNERS }) => [...document.querySelectorAll(`${selector} *`)].flatMap((el) => {
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  if (r.width < 24 || r.height < 16 || cs.visibility === 'hidden') return [];
  const name = `${el.tagName.toLowerCase()}.${el.className?.baseVal ?? el.className}`.slice(0, 60);
  const painted = !/,\s*0\)$/.test(cs.backgroundColor) || parseFloat(cs.borderTopWidth) > 0;
  const radius = parseFloat(cs.borderTopLeftRadius);
  const isCircle = cs.borderTopLeftRadius.endsWith('%') || radius * 2 >= Math.min(r.width, r.height) - 1;
  const isPicture = el.closest('[data-qa="lobby-stage"], .at-look, .at-stage, .kyoto-switch') !== null;
  return [
    ...(painted && !CORNERS.includes(radius) && !isCircle && !isPicture ? [`corner of ${radius}px on ${name}`] : []),
    ...(cs.backdropFilter && cs.backdropFilter !== 'none' ? [`glass on ${name}`] : []),
  ];
}), { selector: root, CORNERS: [0, 6, 10, 14, 20] });

async function lobby(w, h) {
  const at = `lobby ${w}x${h}`;
  const page = await openLobby(w, h);
  const open = async (view) => {
    await page.locator(`[data-qa="mode-${view}"]`).click({ timeout: 8000 });
    await settle(page, 900);
    for (const stray of await strays(page, '.lc-lobby')) check(`${at} ${view}`, false, stray);
  };

  /** The one yellow button of a view: its place, and what a finger in its middle meets. */
  const mainButtons = () => page.evaluate(() => [...document.querySelectorAll('.lc-dock-wrap .ui-btn.is-main')].flatMap((b) => {
    const r = b.getBoundingClientRect();
    if (!r.width) return [];
    return [{ middle: r.left + r.width / 2, height: r.height, reached: b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) }];
  }));
  const wide = w >= 1024 && h > 520;

  await open('casual');
  let l = await looks(page, ['.lc-top', '.lc-dock-wrap', '.lc-dock--casual', '.lc-status', '.lc-nav', '.lc-nav-item.is-chosen .ui-stone', '.lc-nav-item.is-chosen', '.lc-nav-item:not(.is-chosen)', '.lc-table', '.lc-stool.is-own']);
  for (const s of ['.lc-top', '.lc-dock-wrap', '.lc-dock--casual']) check(at, l[s] && !l[s].box, `${s} stands on the floor, without ground or border`);
  const edge = Math.min(...(await page.locator('.lc-brand, .lc-nav').evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).filter((r) => r.width).map((r) => r.left))));
  check(at, Math.abs(w - l['.lc-status'].right - edge) <= 1, `left and right edge are equal (${edge} and ${w - l['.lc-status'].right})`);
  if (w < 560) check(at, Math.abs(l['.lc-dock--casual'].left - edge) <= 1 && Math.abs(l['.lc-dock--casual'].right - (w - edge)) <= 1, `head and menu share their edges (${edge} and ${l['.lc-dock--casual'].left})`);
  check(at, l['.lc-nav-item.is-chosen .ui-stone'].box && l['.lc-nav-item.is-chosen'].color !== l['.lc-nav-item:not(.is-chosen)'].color, 'the open view is the stone in the groove');
  let main = await mainButtons();
  check(at, main.length === 1 && main[0].reached && main[0].height >= 52, `one yellow button, in reach at once (${JSON.stringify(main)})`);
  const middle = (box) => (box.left + box.right) / 2;
  check(at, Math.abs(middle(l['.lc-table']) - middle(l['.lc-stool.is-own'])) <= 1, 'the own place stands in the middle of the table');
  // The table leans a little towards the pointer.
  if (wide) check(at, Math.abs(middle(l['.lc-table']) - main[0].middle) <= 3, `table and yellow button stand on one axis (${middle(l['.lc-table'])} and ${main[0].middle})`);
  if (wide || h > 700) check(at, l['.lc-table'].width >= Math.min(w * 0.55, h * 0.5), `the table is the largest thing in the room, not ${Math.round(l['.lc-table'].width)}px`);

  await open('competitive');
  l = await looks(page, ['.lc-tier.is-chosen .ui-stone', '.lc-tier.is-locked', '.lc-dock--competitive', '.lc-table', '.lc-qty .lc-num', '.lc-qty-unit', '.lc-signet-blinds']);
  check(at, !l['.lc-dock--competitive'].box, 'the menu of Competitive stands on the floor');
  check(at, l['.lc-tier.is-chosen .ui-stone'].box, 'the chosen stake is the stone in the groove');
  check(at, l['.lc-tier.is-locked'], 'locked stakes stay in the list');
  check(at, [l['.lc-qty .lc-num'], l['.lc-qty-unit'], l['.lc-signet-blinds']].every((part) => /Instrument|Hepta/.test(part.font)), 'numbers and units in the two typefaces of the house');
  main = await mainButtons();
  check(at, main.length === 1 && main[0].height >= 52, `one yellow button, not ${main.length}`);
  if (wide) check(at, l['.lc-table'].right < l['.lc-dock--competitive'].left, 'table and menu stand side by side');
  const dim = await page.evaluate(() => [...document.querySelectorAll('.lc-tier.is-locked')].map((el) => {
    let opacity = 1;
    for (let e = el; e && e !== document.body; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity);
    return opacity;
  }));
  check(at, dim.every((o) => o >= 0.72), `locked stakes stay readable (opacity ${dim})`);

  for (const view of ['rangliste', 'shop']) {
    await open(view);
    l = await looks(page, ['.lc-main', '.lc-sheet', '.lc-row:not(.is-you)', '.lc-own-stone', '.at-look', '.at-piece', '.at-piece-state.is-good', '.at-row:has([data-qa="equip-rim-default"])']);
    check(`${at} ${view}`, l['.lc-main'].background === PETROL && !l['.lc-sheet'].box, `the view stands on the floor of the club, without a sheet (${l['.lc-main'].background})`);
    const column = await page.evaluate(() => { const s = document.querySelector('.lc-sheet'); const cs = getComputedStyle(s); return s.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); });
    check(`${at} ${view}`, column <= 1120, `its column is at most 1120px wide (${column})`);
    if (view === 'rangliste') {
      check(at, l['.lc-row:not(.is-you)'].radius === 0 && !l['.lc-row:not(.is-you)'].box, 'a place in the ranking is a line, not a card');
      check(at, l['.lc-own-stone'].background === IVORY && l['.lc-own-stone'].radius === 10, 'the own place is a stone of ivory');
    } else {
      check(at, !l['.at-look'].box && !l['.at-piece'].box, 'a piece lies free, without a frame');
      check(at, (await page.locator('.at-look svg').count()) === 0, 'pieces are pictures, not drawn icons');
      check(at, !l['.at-row:has([data-qa="equip-rim-default"])'].box, 'the league rims lie free like every other piece');
      check(at, (await page.locator('.at-row .at-piece.is-worn .ui-tag').allInnerTexts()).every((word) => word.trim() === 'Angelegt') && (await page.locator('.at-piece.is-worn').count()) === 10, 'one worn piece on each of the ten shelves, marked with a word');
    }
  }
  await page.context().close();
}

async function result(w, h) {
  const at = `summary ${w}x${h}`;
  const page = await openLobby(w, h, SUMMARY);
  await settle(page, 2500);
  const l = await looks(page, ['.lc-result', '.lc-result-column', '.lc-result-rp .lc-num', '.lc-result-rp .lc-qty', '.lc-result-continue', '.lc-result-strip > div:nth-child(1)', '.lc-result-strip > div:nth-child(2)', '.lc-result-strip > div:nth-child(3)']);
  const root = l['.lc-result'];
  check(at, root.position === 'fixed' && root.width === w && root.height === h && root.background === PETROL, `fills the screen with the floor (${root.background})`);
  check(at, !l['.lc-result-column'].box, 'the column has no frame');
  check(at, l['.lc-result-column'].width <= 1120, `the column is at most 1120px wide (${l['.lc-result-column'].width})`);
  for (const stray of await strays(page, '.lc-result')) check(at, false, stray);
  const sizes = await page.evaluate(() => [...document.querySelectorAll('.lc-result *')].filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim())).map((el) => parseFloat(getComputedStyle(el).fontSize)));
  sizes.sort((a, b) => b - a);
  check(at, sizes[0] >= 100 && sizes[0] >= 2 * sizes[1], `one huge number, everything else far smaller (${sizes[0]} and ${sizes[1]})`);
  check(at, l['.lc-result-rp .lc-qty'].color === 'rgb(134, 227, 171)', `a gain is mint green (${l['.lc-result-rp .lc-qty'].color})`);
  const strip = [1, 2, 3].map((n) => l[`.lc-result-strip > div:nth-child(${n})`]);
  check(at, strip.every((s) => Math.abs(s.width - strip[0].width) <= 1.5 && s.height === strip[0].height), 'three equal figures side by side');
  check(at, (await page.locator('.lc-result .ui-btn.is-main').count()) === 1 && l['.lc-result-continue'].height >= 44, 'one main button, large enough for a finger');
  check(at, (await page.locator('.lc-result-chip').count()) === 0, 'the rim of a chip waits for a new league');
  await page.context().close();
}

/** The own stack is plain text: a tap on it opens the stickers and never switches chips to big blinds. */
async function ownSeat(w, h) {
  const at = `table ${w}x${h}`;
  const room = await new MockRoom({ seats: 6 }).init();
  const page = await openPage(browser, { w, h });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await room.fill(0, 5);
  await settle(page, 1200);
  if (w < h) {
    check(at, (await page.locator('[data-qa="quick-seat"]').count()) === 1, 'who only watches finds one way to a chair');
    check(at, !/Bot-Platz/.test(await page.locator('body').innerText()), 'no word about bots');
  }
  await room.seatHero(0, 'LayoutTest');
  await settle(page, 900);
  const stack = page.locator('[data-qa="seat"].is-hero .kyoto-player-stack');
  const before = await stack.innerText();
  await stack.click();
  await settle(page, 700);
  check(at, (await stack.innerText()) === before, `the own stack stays "${before}"`);
  check(at, (await page.locator('[data-qa="sticker-circle"]:visible').count()) > 0, 'a tap on the own seat opens the stickers');
  await page.keyboard.press('Escape');
  await settle(page, 500);
  await page.locator('[data-qa="bb-toggle"]').first().click();
  await settle(page, 400);
  check(at, /BB/.test(await stack.innerText()), 'the switch at the top left shows big blinds');
  await page.context().close();
}

/** The open ranking lies beside the table, never on its rail or on a stool. */
async function ranking(w, h) {
  const at = `ranking ${w}x${h}`;
  const room = await new MockRoom({ seats: 6 }).init();
  const page = await openPage(browser, { w, h });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await room.fill(0, 6);
  await page.locator('.kyoto-table-img').evaluate((img) => img.decode());
  await settle(page, 1400);
  const board = page.locator('[data-qa="leaderboard"]');
  check(at, /is-open/.test((await board.getAttribute('class')) ?? ''), 'it is open on its own');
  const cut = await board.locator('ol').evaluate((el) => el.scrollHeight - el.clientHeight);
  check(at, cut === 0, `all six stand in it, ${cut} px are out of sight`);
  const on = await board.evaluate((el) => {
    const b = el.getBoundingClientRect();
    // [centre line left, right, height, radius] of every round thing it could touch
    const pill = (r) => [r.left + r.height / 2, r.right - r.height / 2, r.top + r.height / 2, r.height / 2];
    return ['.kyoto-table-img', '[data-qa="seat"]'].filter((sel) => [...document.querySelectorAll(sel)].some((x) => {
      const [left, right, y, radius] = pill(x.getBoundingClientRect());
      const dx = Math.max(0, left - b.right, b.left - right);
      return Math.hypot(dx, Math.max(0, b.top - y, y - b.bottom)) < radius;
    }));
  });
  check(at, on.length === 0, `it lies on ${on.join(' and ')}`);
  await page.context().close();
}

const stations = [
  ...[[1366, 768], [956, 440], [768, 1024], [393, 852]].map((size) => () => lobby(...size)),
  ...[[1366, 768], [393, 852], [852, 393]].map((size) => () => result(...size)),
  ...[[1366, 768], [393, 852]].map((size) => () => ownSeat(...size)),
  ...[[1024, 768], [1180, 820], [1440, 900], [1920, 1080]].map((size) => () => ranking(...size)),
];
const lane = async () => { for (let run = stations.shift(); run; run = stations.shift()) await run(); };
await Promise.all([lane(), lane(), lane()]);
await browser.close();
for (const f of fails) console.log(`FAIL ${f}`);
console.log(fails.length ? `\n${fails.length} FAILED` : 'every rule of look holds');
process.exit(fails.length ? 1 : 0);
