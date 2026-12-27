/**
 * Everything in the lobby can be reached. By finger, on small windows: what one can press can be scrolled into view and
 * lies free, nothing runs out at the side, no word is too small. For a screen reader: one heading of the first level,
 * the content in one <main>, a spoken name that begins with the words on the button. With the keyboard: the focus never
 * falls back to the page, a shelf is one stop. And every address has its title.
 *   node scripts/qa/lobby-reach.mjs [WxH,...] [scene,...]
 */
import { launch, openPage, atRest, settle, BASE } from './harness.mjs';
import { LOBBY } from './scenes/lobby.mjs';

const sizes = (process.argv[2] ?? '393x660,734x343,667x375,640x360,320x568,360x640').split(',');
const VIEWS = [
  'lobby-casual', 'lobby-today', 'lobby-create-more', 'lobby-created', 'lobby-join-recent', 'lobby-competitive', 'lobby-competitive-guest', 'lobby-competitive-locked',
  'lobby-refill', 'lobby-refill-ask', 'lobby-refill-short', 'lobby-refill-wait', 'lobby-search', 'lobby-search-broken', 'lobby-search-waiting', 'lobby-challenges', 'lobby-challenges-guest',
  'lobby-ranking', 'lobby-friends', 'lobby-friends-guest', 'lobby-friends-party', 'lobby-friends-empty', 'lobby-shop', 'lobby-tryon', 'lobby-account', 'lobby-account-signed-in', 'lobby-account-delete',
  'lobby-notice', 'lobby-summary', 'lobby-summary-league', 'lobby-summary-challenges',
];
const views = process.argv[3]?.split(',') ?? VIEWS;
const fails = [];
const check = (where, problems) => {
  for (const p of problems) fails.push(`${where}: ${p}`);
  console.log(`${problems.length ? 'FAIL' : 'ok  '} ${where}${problems.map((p) => `\n       ${p}`).join('')}`);
};
const browser = await launch();

/** What breaks a rule on the page as it stands. Scrolls every list on it. */
const look = async () => {
  const out = [];
  const CONTROLS = 'button:not(:disabled), a[href], input, textarea, select, [role="slider"]';
  const seen = (el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  const words = (text) => (text ?? '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();
  const short = (el) => (el.getAttribute('aria-label') ?? el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const silent = '.kyoto-sr-only, [aria-hidden="true"]';
  const textOf = (root, take) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) if (walker.currentNode.textContent.trim() && seen(walker.currentNode.parentElement)) take(walker.currentNode, walker.currentNode.parentElement);
  };
  const scrolls = (el, along) => el[`scroll${along}`] > el[`client${along}`] + 1 && /auto|scroll/.test(getComputedStyle(el)[along === 'Height' ? 'overflowY' : 'overflowX']);

  const dialog = [...document.querySelectorAll('[role="dialog"]')].filter(seen).at(-1);
  const page = dialog ?? document.body;
  const headings = [...document.querySelectorAll('h1')].filter(seen).map((h) => h.textContent.trim());
  if (!dialog && headings.length !== 1) out.push(`${headings.length} headings of the first level: ${headings.join(' | ')}`);
  const mains = [...document.querySelectorAll('main')].filter(seen);
  if (!dialog && mains.length !== 1) out.push(`${mains.length} elements <main>`);
  if (document.querySelector('[role="dialog"] main')) out.push('a <main> inside a dialog');

  for (const el of [...page.querySelectorAll(CONTROLS)].filter((e) => seen(e) && !e.closest('[inert]'))) {
    if (!dialog && !el.closest('main, header')) out.push(`"${short(el)}" stands outside <main> and the head`);
    const label = el.getAttribute('aria-label');
    if (label) {
      let shown = '';
      textOf(el, (node, parent) => { if (!parent.closest(silent)) shown += ` ${node.textContent}`; });
      if (!words(label).startsWith(words(shown))) out.push(`"${words(shown)}" is spoken as "${label}"`);
    }
    for (let box = el.parentElement; box; box = box.parentElement) {
      const [r, b] = [el.getBoundingClientRect(), box.getBoundingClientRect()];
      if (scrolls(box, 'Height')) box.scrollTop += r.top + r.height / 2 - b.top - box.clientHeight / 2;
      if (scrolls(box, 'Width')) box.scrollLeft += r.left + r.width / 2 - b.left - box.clientWidth / 2;
    }
    await new Promise((next) => requestAnimationFrame(next));
    const r = el.getBoundingClientRect();
    const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
    const hit = x >= 0 && y >= 0 && x < innerWidth && y < innerHeight ? document.elementFromPoint(x, y) : null;
    if (!hit || !(el.contains(hit) || hit.closest('label')?.contains(el))) out.push(`"${short(el)}" cannot be reached at ${Math.round(x)},${Math.round(y)}: ${hit ? `under ${hit.tagName.toLowerCase()}.${hit.classList[0] ?? ''}` : 'outside the window'}`);
    if (r.right > innerWidth + 1 || r.left < -1) out.push(`"${short(el)}" runs out at the side`);
  }
  // What is only a picture of a table or a seat is small because the picture is.
  textOf(page, (node, el) => {
    if (el.closest(`${silent}, .at-look, .at-stage, .lc-stage`)) return;
    const range = document.createRange();
    range.selectNodeContents(node);
    const { width, left, right } = range.getBoundingClientRect();
    if (width < 2) return;
    if (parseFloat(getComputedStyle(el).fontSize) < 10.95) out.push(`"${node.textContent.trim().slice(0, 30)}" is ${getComputedStyle(el).fontSize} small`);
    let swiped = false;
    for (let box = el; box; box = box.parentElement) swiped ||= scrolls(box, 'Width');
    if (!swiped && (right > innerWidth + 1 || left < -1)) out.push(`"${node.textContent.trim().slice(0, 30)}" runs out at the side`);
  });
  return [...new Set(out)];
};

const jobs = sizes.flatMap((size) => views.map((view) => async () => {
  const [w, h] = size.split('x').map(Number);
  let page;
  try {
    page = await LOBBY[view]({ open: (more = {}) => openPage(browser, { w, h, ...more }), picture: async () => {} });
    await atRest(page);
    check(`${view} ${size}`, await page.evaluate(look));
  } finally {
    await page?.context().close();
  }
}));

/** From `scene`, one key press after the other: `[what, selector to focus first or null, key, what has the focus then]`. */
const walk = (scene, steps) => async () => {
  const page = await LOBBY[scene]({ open: (more = {}) => openPage(browser, { w: 1366, h: 768, ...more }), picture: async () => {} });
  await atRest(page);
  const problems = [];
  for (const [what, from, key, then] of steps) {
    if (from) await page.locator(from).first().focus();
    await page.keyboard.press(key);
    await settle(page, 500);
    // What was answered fades before it goes.
    await page.waitForFunction(() => document.activeElement !== document.body, null, { timeout: 2000 }).catch(() => {});
    const at = await page.evaluate((sel) => { const el = document.activeElement; return { ok: el.matches(sel), name: `${el.tagName.toLowerCase()}.${el.classList[0] ?? ''} "${(el.getAttribute('aria-label') ?? el.textContent).trim().slice(0, 40)}"` }; }, then);
    if (!at.ok) problems.push(`${what}: the focus is on ${at.name}`);
  }
  check(`${scene}, keyboard`, problems);
  await page.context().close();
};
jobs.push(
  walk('lobby-casual', [
    ['a step', '[data-qa="casual-create-open"]', 'Enter', 'h1'],
    ['back to the start', '[data-qa="setup-back"]', 'Enter', '[data-qa="casual-create-open"]'],
    ['by code', '[data-qa="casual-join-open"]', 'Enter', '#lobby-join'],
    ['back from the code', '[data-qa="setup-back"]', 'Enter', '[data-qa="casual-join-open"]'],
  ]),
  walk('lobby-friends', [
    ['the window of a friend', '.friend-row .player-name', 'Enter', '[role="dialog"], [role="dialog"] *'],
    ['closing it', null, 'Escape', '.friend-row .player-name'],
  ]),
  walk('lobby-notice', [['an answered invitation', '[data-qa="notice-no"]', 'Enter', 'button, h1']]),
  walk('lobby-refill', [['chips filled up', '[data-qa="competitive-start"]', 'Enter', 'button, h1']]),
  walk('lobby-account-signed-in', [['signing out', '[data-qa="signout"]', 'Enter', 'button, h1']]),
);

/** In the Atelier Tab goes from shelf to shelf and the arrow keys along one. A shelf with a second row, or with a switch, has a second stop. */
jobs.push(async () => {
  const page = await LOBBY['lobby-shop']({ open: (more = {}) => openPage(browser, { w: 1366, h: 768, ...more }), picture: async () => {} });
  await atRest(page);
  const problems = [];
  const shelves = await page.locator('[data-qa="shop"] [role="group"]').evaluateAll((all) => all.map((g) => ({ name: document.getElementById(g.getAttribute('aria-labelledby'))?.textContent, buttons: g.querySelectorAll('button').length, stops: [...g.querySelectorAll('button')].filter((b) => b.tabIndex === 0 && !b.disabled).length })));
  if (shelves.length < 5) problems.push(`only ${shelves.length} shelves`);
  for (const { name, buttons, stops } of shelves) if (!name || stops < 1 || stops > 2) problems.push(`shelf "${name}": ${stops} stops for ${buttons} buttons`);
  const here = () => page.evaluate(() => ({ shelf: document.activeElement.closest('[role="group"]')?.getAttribute('aria-labelledby') ?? null, name: document.activeElement.textContent || document.activeElement.getAttribute('aria-label') }));
  await page.locator('[data-qa="shop"] [role="group"] button[tabindex="0"]').first().focus();
  const first = await here();
  await page.keyboard.press('ArrowRight');
  const second = await here();
  await page.keyboard.press('Tab');
  const third = await here();
  await page.keyboard.press('Shift+Tab');
  const back = await here();
  if (second.shelf !== first.shelf || second.name === first.name) problems.push(`the arrow led from "${first.name}" to "${second.name}"`);
  if (third.shelf === first.shelf) problems.push('Tab stays on the shelf');
  if (back.name !== second.name) problems.push(`coming back leads to "${back.name}" instead of "${second.name}"`);
  check('lobby-shop, keyboard', problems);
  await page.context().close();
});

jobs.push(async () => {
  const page = await openPage(browser, { w: 1366, h: 768 });
  const problems = [];
  for (const [path, title] of [['/', 'Poker Club'], ['/room/CLUB-QA234', 'Tisch CLUB-QA234, Poker Club'], ['/hand/QAHAND23456789ABCDEF', 'Geteilte Hand, Poker Club'], ['/abend/ABCDEFGHJKLM', 'Pokerabend, Poker Club']]) {
    await page.goto(`${BASE}${path}`);
    await settle(page, 700);
    const now = await page.title();
    if (now !== title) problems.push(`${path} is called "${now}"`);
  }
  check('titles', problems);
  await page.context().close();
});

const lane = async () => { for (let job = jobs.shift(); job; job = jobs.shift()) await job().catch((e) => check('a scene did not open', [String(e).split('\n')[0]])); };
await Promise.all([lane(), lane()]);
await browser.close();
console.log(fails.length ? `\n${fails.length} problems` : '\nall reached');
process.exit(fails.length ? 1 : 0);
