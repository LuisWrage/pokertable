/**
 * Rules of look that only a browser can answer, measured on the finished page: what is a box, what floats, which corner
 * is round, what stands on one edge, what a tap on the own seat does. (.claude/rules/kyoto-visual-lock.md)
 *   node scripts/qa/look.mjs
 */
import { launch, openPage, MockRoom, BASE, settle, openView } from './harness.mjs';

const fails = [];
const check = (where, ok, what) => { if (!ok) fails.push(`${where}: ${what}`); };
const browser = await launch();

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
    edges: ['Top', 'Right', 'Bottom', 'Left'].filter((s) => parseFloat(cs[`border${s}Width`]) > 0).join(),
    ground: !clear(cs.backgroundColor) || cs.backgroundImage !== 'none' || cs.boxShadow !== 'none', left: r.left, right: r.right, width: r.width, height: r.height, cssHeight: cs.height, cssWidth: cs.width,
    color: cs.color, background: cs.backgroundColor, radius: parseFloat(cs.borderTopLeftRadius) || 0, shadow: cs.boxShadow,
    font: cs.fontFamily, size: cs.fontSize, weight: cs.fontWeight, gap: cs.columnGap, filter: cs.filter, transform: cs.transform, position: cs.position,
  }];
})), selectors);

/** The corners there are (--radius-* in design-tokens.css): everything visible has one of them or round ends. Glass that
    blurs is dear on an old phone, so only what floats over the room is made of it. */
const CORNERS = [0, 3, 4, 5, 10, 12, 14, 18, 24, 26, 28, 30, 34];
const GLASS = '.lc-result-sheet';
const strays = (page, root) => page.evaluate(({ selector, corners, glass }) => [...document.querySelectorAll(`${selector} *`)].flatMap((el) => {
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  if (r.width < 24 || r.height < 16 || cs.visibility === 'hidden') return [];
  const name = `${el.tagName.toLowerCase()}.${el.className?.baseVal ?? el.className}`.slice(0, 60);
  const painted = !/,\s*0\)$/.test(cs.backgroundColor) || parseFloat(cs.borderTopWidth) > 0;
  const radius = parseFloat(cs.borderTopLeftRadius);
  const isCircle = cs.borderTopLeftRadius.endsWith('%') || radius * 2 >= Math.min(r.width, r.height) - 1;
  const isPicture = el.closest('[data-qa="lobby-stage"], .lc-exhibit, .kyoto-switch') !== null;
  return [
    ...(painted && !corners.includes(radius) && !isCircle && !isPicture ? [`corner of ${radius}px on ${name}`] : []),
    ...(cs.backdropFilter && cs.backdropFilter !== 'none' && !el.matches(glass) ? [`glass on ${name}`] : []),
  ];
}), { selector: root, corners: CORNERS, glass: GLASS });

/** The stone behind everything with all that darkens or lights it, and how much of the table is seen. */
const WALL = () => ({
  wall: [...document.querySelectorAll('.lc-room > :not(.lc-plane)')].map((el) => { const cs = getComputedStyle(el); return `${el.className} ${cs.opacity} ${cs.backgroundColor} ${cs.backgroundImage}`; }).join(' | '),
  table: getComputedStyle(document.querySelector('.lc-plane')).opacity,
});

async function lobby(w, h) {
  const at = `lobby ${w}x${h}`;
  const page = await openLobby(w, h);
  const open = async (view) => {
    await openView(page, view);
    await settle(page, 900);
    for (const stray of await strays(page, '.lc-lobby')) check(`${at} ${view}`, false, stray);
  };

  await open('casual');
  if (w < 768 && h > w) {
    const air = await page.evaluate(() => {
      const said = document.querySelector('.lc-today').getBoundingClientRect();
      return Math.round(document.querySelector('.lc-cta').getBoundingClientRect().top - said.bottom);
    });
    check(at, air <= 24, `the main button follows on the line of the day, not ${air}px below it`);
  }
  let l = await looks(page, ['.lc-top', '.lc-dock-wrap', '.lc-dock', '.lc-brand', '.lc-status', '.lc-pane:not(.lc-today) .lc-pane-title', '.lc-nav-item.is-active', '.lc-nav-item:not(.is-active)', '.lc-nav .rail-mark', '.lc-cta']);
  for (const s of ['.lc-top', '.lc-dock']) check(at, l[s] && !l[s].box, `${s} floats on the room, without ground or border`);
  const upright = w < 768 && h > w;
  const low = h <= 520 && w > h;
  check(at, l['.lc-dock-wrap'].ground === !low, 'the menu lies on a pane everywhere but on a phone low on its side');
  if (upright) check(at, l['.lc-dock-wrap'].left <= 0 && l['.lc-dock-wrap'].right >= w && l['.lc-dock-wrap'].radius === 24, `the sheet is docked to three sides with corners of 24px above (${l['.lc-dock-wrap'].left}, ${l['.lc-dock-wrap'].radius})`);
  if (w > 900 && h > 520) check(at, l['.lc-top'].height === 64, `the head line is 64px high, not ${l['.lc-top'].height}`);
  if (!upright && !low) check(at, l['.lc-dock-wrap'].width <= 1180 && Math.abs(l['.lc-dock-wrap'].left - (w - l['.lc-dock-wrap'].right)) <= 1, `the pane stands in the middle, at most 1180px wide (${l['.lc-dock-wrap'].width})`);
  if (low) check(at, Math.abs(l['.lc-brand'].left - l['.lc-pane:not(.lc-today) .lc-pane-title'].left) <= 1, `head line and menu share the left edge (${l['.lc-brand'].left} and ${l['.lc-pane:not(.lc-today) .lc-pane-title'].left})`);
  check(at, Math.abs(w - l['.lc-status'].right - l['.lc-brand'].left) <= 1, `left and right edge are equal (${l['.lc-brand'].left} and ${w - l['.lc-status'].right})`);
  const mark = l['.lc-nav .rail-mark'];
  const chosen = l['.lc-nav-item.is-active'];
  const plate = mark.background;
  check(at, mark.ground && Math.abs(mark.left - chosen.left) <= 1 && Math.abs(mark.width - chosen.width) <= 1, `the plate of the rail lies under the open room (${mark.left}, ${mark.width} and ${chosen.left}, ${chosen.width})`);
  check(at, l['.lc-nav-item.is-active'].color !== l['.lc-nav-item:not(.is-active)'].color, 'the open room is brighter than the others');

  await open('competitive');
  l = await looks(page, ['.lc-brand', '.lc-tier.is-active', '.lc-dock-wrap .rail-mark', '.lc-tier.is-locked', '.lc-tier.is-locked::before', '.lc-cta', '.lc-dock--competitive', '.lc-dock-wrap .lc-qty', '.lc-qty .lc-num', '.lc-qty-unit']);
  if (low) check(at, !l['.lc-tier.is-locked'].ground && l['.lc-tier.is-locked::before'].cssHeight === '1px', 'a stake is a plain line with a hairline below, not a box');
  check(at, l['.lc-tier.is-active'].ground || l['.lc-dock-wrap .rail-mark']?.ground, 'the chosen stake lies on a plate');
  check(at, l['.lc-tier.is-locked'], 'locked stakes stay in the list');
  const lines = await page.evaluate(() => [...document.querySelectorAll('.lc-tier')].map((el) => `${el.offsetHeight}px, ${[...el.children].filter((c) => !c.matches('.lc-visually-hidden, .lc-tier-lock')).length} parts`));
  check(at, new Set(lines).size === 1, `all four stakes are built the same (${lines.join(' | ')})`);
  check(at, /^"?DM Sans/.test(l['.lc-qty .lc-num'].font) && /^"?DM Sans/.test(l['.lc-qty-unit'].font), 'number and unit in DM Sans');
  check(at, l['.lc-dock-wrap .lc-qty'].gap === '4px', 'number and unit stand 4px apart');
  check(at, l['.lc-cta'].height >= 44, `the main button is at least 44px high, not ${l['.lc-cta'].height}`);
  if (w > 900) check(at, l['.lc-cta'].width <= l['.lc-dock--competitive'].width / 3, 'the main button is not as wide as the menu');
  const dim = await page.evaluate(() => [...document.querySelectorAll('.lc-tier.is-locked')].map((el) => {
    let opacity = 1;
    for (let e = el; e && e !== document.body; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity);
    return opacity;
  }));
  check(at, dim.every((o) => o >= 0.72), `locked stakes stay readable (opacity ${dim})`);

  const { wall } = await page.evaluate(WALL);
  for (const [view, width] of [['rangliste', 960], ['shop', 960]]) {
    await open(view);
    const sheet = (await looks(page, ['.lc-dock-wrap']))['.lc-dock-wrap'];
    l = await looks(page, ['.lc-read', '.lc-sheet-head', '.lc-room', '.lc-row:not(.is-you)', '.lc-row.is-you', '.lc-vitrine', '.lc-fach.is-worn', '.lc-exhibit']);
    const ground = l['.lc-read'];
    check(`${at} ${view}`, !l['.lc-sheet-head'].box, 'the head stands in front of the stone');
    check(`${at} ${view}`, ['ground', 'background', 'radius', 'shadow'].every((k) => ground[k] === sheet[k]), `the page lies on the ground of the menu (${ground.background}, ${ground.radius}px and ${sheet.background}, ${sheet.radius}px)`);
    if (upright) check(`${at} ${view}`, ground.left <= 0 && ground.right >= w, `the ground is docked to the sides (${ground.left}, ${ground.right})`);
    check(`${at} ${view}`, l['.lc-sheet-head'].width <= width, `its text is at most ${width}px wide`);
    const behind = await page.evaluate(WALL);
    check(`${at} ${view}`, l['.lc-room'].transform === 'none' && behind.wall === wall, `the wall is the one behind the table, no brighter (${behind.wall} and ${wall})`);
    check(`${at} ${view}`, behind.table === '0', `the table with its light steps out (${behind.table})`);
    if (view === 'rangliste') {
      check(at, l['.lc-row:not(.is-you)'].radius === 0 && l['.lc-row:not(.is-you)'].shadow === 'none', 'a place in the ranking is a line, not a card');
      check(at, l['.lc-row.is-you'].background === plate, `the own place lies on the plate of indigo (${l['.lc-row.is-you'].background})`);
    } else {
      check(at, !l['.lc-exhibit'].box, 'an exhibit has no spot or box behind it');
      check(at, l['.lc-vitrine'].ground && l['.lc-fach.is-worn'].background === plate, 'a shelf is a hollow like the stakes, what is worn lies on the plate of indigo');
      check(at, (await page.locator('.lc-shop .lc-exhibit svg').count()) === 0, 'exhibits are pictures, not drawn icons');
    }
  }
  await page.context().close();
}

async function result(w, h) {
  const at = `summary ${w}x${h}`;
  const page = await openLobby(w, h, SUMMARY);
  await settle(page, 2500);
  const l = await looks(page, ['.lc-result', '.lc-result-column', '.lc-result-rp', '.lc-result-rp-value', '.lc-result-rp-unit', '.lc-result-track', '.lc-result-sheet', '.lc-result-continue', '.lc-result-strip > div:nth-child(1)', '.lc-result-strip > div:nth-child(2)', '.lc-result-strip > div:nth-child(3)']);
  const root = l['.lc-result'];
  check(at, root.position === 'fixed' && root.width === w && root.height === h && /^color\(srgb 0\.035\d* 0\.043\d* 0\.058\d* \/ 0\.4\)$/.test(root.background), 'fills the screen, the room stays as a shadow behind it');
  check(at, !l['.lc-result-column'].box, 'the column has no frame');
  const upright = w < h && w <= 767;
  const sheet = l['.lc-result-sheet'];
  if (upright) check(at, sheet.ground && sheet.left <= 0 && sheet.right >= w && sheet.radius === 28, `what was counted lies on a sheet docked to the sides (${sheet.left}, ${sheet.radius})`);
  else check(at, sheet.width === 0, 'only the upright phone has a sheet');
  if (!upright && h > 520) check(at, l['.lc-result-column'].width <= 480, 'the column is at most 480px wide');
  for (const stray of await strays(page, '.lc-result')) check(at, false, stray);
  const glow = await page.evaluate(() => [...document.querySelectorAll('.lc-result *')].filter((el) => {
    const cs = getComputedStyle(el);
    return (cs.boxShadow !== 'none' && !el.matches('.lc-result-sheet, .lc-cta')) || cs.backgroundImage.includes('radial-gradient') || cs.filter.includes('blur');
  }).map((el) => el.className));
  check(at, glow.length === 0, `no glow, and a shadow only under the main button (${glow})`);
  check(at, l['.lc-result-rp-value'].size === '56px' && l['.lc-result-rp-unit'].size === '16px', 'a 56px figure with a 16px unit');
  check(at, l['.lc-result-rp'].color === 'rgb(76, 195, 138)', `a gain is green (${l['.lc-result-rp'].color})`);
  check(at, l['.lc-result-track'].height === 4, 'the line to the next rank is 4px high');
  const strip = [1, 2, 3].map((n) => l[`.lc-result-strip > div:nth-child(${n})`]);
  check(at, strip.every((s) => Math.abs(s.width - strip[0].width) <= 1.5 && s.height === strip[0].height), 'three equal figures side by side');
  const foot = l['.lc-result-continue'];
  if (upright) check(at, foot.height >= 48 && Math.abs(foot.left - 20) <= 1 && Math.abs(w - foot.right - 20) <= 1, `the button at the foot stands on both edges (${foot.left}, ${w - foot.right})`);
  else check(at, foot.height >= 44 && foot.width < l['.lc-result-column'].width * 0.8, 'a compact button');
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
