/**
 * The lobby on a phone held upright, measured: one left and one right edge for everything on the room and one for what
 * lies on the sheet, a sheet flush with the screen, no letter in a corner, 44px for every finger, room for the home bar,
 * one button that leads, and clear cloth between the light line of the table and what lies inside it.
 *   node scripts/qa/lobby-upright.mjs [WxH,...]
 */
import { launch, openPage, settle, atRest, BASE, IPHONE_EDGES } from './harness.mjs';
import { FRIENDS, mockSocial, NOBODY, SIGNED_IN } from './social-mock.mjs';

process.env.QA_SAFE ??= 'iphone';
const sizes = (process.argv[2] ?? '320x568,360x640,375x667,393x702,393x852,402x874,440x956').split(',').map((s) => s.split('x').map(Number));
const GUEST = { account: null, providers: ['google', 'discord'] };
const DONE = {
  seasonId: 'S1', rp: 70, competitive: { sessions: 2, hands: 60, netBb: 4 }, leaves: [], booked: [], keepsakes: [],
  day: { id: 'win-three', count: 3 }, dayEndsAt: Date.now() + 9e6, week: [], weekEndsAt: Date.now() + 9e7,
  season: { pair: 1, twoPair: 0, trips: 0, straight: 0, flush: 0, fullHouse: 0, quads: 0, bluff: 0, knockout: 0, streak: 0, stamina: 0 },
};
const PEOPLE = [
  { who: 'player', account: { ...SIGNED_IN, account: { ...SIGNED_IN.account, name: 'bigtelly' } }, name: 'bigtelly', state: NOBODY, challenges: DONE },
  { who: 'long name, friends', account: { ...SIGNED_IN, account: { ...SIGNED_IN.account, name: 'Maximilian-Alexa' } }, name: 'Maximilian-Alexa', state: { ...NOBODY, friends: FRIENDS }, challenges: DONE },
  { who: 'guest', account: GUEST, name: 'Luis', state: NOBODY, challenges: null },
];

const fails = [];
const check = (at, ok, text) => { if (!ok) { fails.push(`${at}: ${text}`); console.log(`FAIL ${at}: ${text}`); } };

/** Everything the page can say about itself in one go. */
const measure = async (page) => { await atRest(page); return page.evaluate(() => {
  const seen = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && !e.closest('[hidden], .lc-visually-hidden, [inert]'); };
  const push = () => { const e = document.querySelector('.lc-lobby'); e.scrollLeft = 99; const by = e.scrollLeft; e.scrollLeft = 0; return by; };
  const box = (s) => { const e = [...document.querySelectorAll(s)].find(seen); if (!e) return null; const { left, right, top, bottom, width, height } = e.getBoundingClientRect(); return { left, right, top, bottom, width, height, radius: parseFloat(getComputedStyle(e).borderTopLeftRadius), foot: parseFloat(getComputedStyle(e).borderBottomLeftRadius) }; };
  const lines = [...document.querySelectorAll('.lc-dock-wrap *')].filter((e) => seen(e) && [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim())).map((e) => {
    const range = document.createRange(); range.selectNodeContents(e);
    const r = range.getBoundingClientRect(); const s = getComputedStyle(e);
    return { text: e.textContent.trim().slice(0, 40), left: r.left, right: r.right, top: r.top + (r.height - parseFloat(s.fontSize)) / 2, size: parseFloat(s.fontSize), weight: Number(s.fontWeight) };
  });
  /* What a finger 22px off the middle of a target still hits. */
  const small = [...document.querySelectorAll('.lc-top button, .lc-dock-wrap button, .lc-tabs button, .lc-dock-wrap input')].filter(seen).flatMap((e) => {
    const r = e.getBoundingClientRect(); const x = r.left + r.width / 2; const y = r.top + r.height / 2;
    if (y < 0 || y > innerHeight) return [];
    const hits = (dx, dy) => { const at = document.elementFromPoint(x + dx, y + dy); return !!at && (e === at || e.contains(at) || at.contains(e) && at.tagName === 'LABEL'); };
    // Half rolled out of a longer list: a finger brings it in first.
    const list = e.closest('.lc-set-list')?.getBoundingClientRect();
    if (list && (y - 22 < list.top || y + 22 > list.bottom)) return [];
    const missed = [[0, -21], [0, 21], [-21, 0], [21, 0]].filter(([dx, dy]) => !hits(dx, dy));
    return missed.length ? [`${e.dataset.qa ?? e.className} (${Math.round(r.width)}x${Math.round(r.height)})`] : [];
  });
  /* The light line of the painted table runs from 268 to 655 of its 924 rows (inner edges). */
  const oval = ((r) => ({ top: r.top + (r.height * 268) / 924, bottom: r.top + (r.height * 655) / 924 }))(document.querySelector('.lc-table').getBoundingClientRect());
  const onCloth = [...document.querySelectorAll('.lc-felt :is(.lc-felt-word, .lc-felt-blinds, .lc-card-face, .kyoto-chip-disc)')].filter(seen).map((e) => e.getBoundingClientRect());
  const cloth = { above: Math.min(...onCloth.map((r) => r.top)) - oval.top, below: oval.bottom - Math.max(...onCloth.map((r) => r.bottom)), wide: document.querySelector('.lc-table').offsetWidth };
  return { lines, small, cloth, wide: document.documentElement.scrollWidth, pushed: push(), sheet: box('.lc-dock-wrap'), brand: box('.lc-brand-mark') ?? box('.lc-bankroll'), profile: box('.lc-profile'), nav: box('.lc-nav'), mark: box('.lc-nav .rail-mark'), today: box('.lc-today'), cta: box('.lc-dock-wrap .lc-cta'), pair: box('.lc-paths-pair'), ghosts: [...document.querySelectorAll('.lc-paths-pair .lc-ghost')].filter(seen).map((e) => ({ width: e.offsetWidth, height: e.offsetHeight })), tall: box('.lc-tiers.rail'), tallMark: box('.lc-tiers.rail > .rail-mark'), tabs: box('.lc-tabs'), strip: (({ backgroundImage, boxShadow, backdropFilter }) => [backgroundImage, boxShadow, backdropFilter ?? 'none'].filter((v) => v !== 'none'))(getComputedStyle(document.querySelector('.lc-tabs') ?? document.body)), tabIcon: box('.lc-tab[aria-current] > svg'), tabPoint: ((e) => e && e.getBoundingClientRect().top + ['top', 'height'].reduce((sum, k) => sum + parseFloat(getComputedStyle(e, '::after')[k]), 0))(document.querySelector('.lc-tab[aria-current] > span')), h2: [...document.querySelectorAll('.lc-paths h2')].filter((e) => e.getBoundingClientRect().height > 2).map((e) => e.textContent) };
}); };

const browser = await launch();
async function run(w, h, { who, account, name, state, challenges }) {
  const at = `${w}x${h} ${who}`;
  const [, , home] = IPHONE_EDGES[`${w}x${h}`] ?? [0, 0, 0];
  const page = await openPage(browser, { w, h, dpr: 1 });
  await page.route('**/api/challenges', (r) => r.fulfill(challenges ? { json: challenges } : { status: 401, json: {} }));
  await page.route('**/api/hands/week', (r) => r.fulfill({ json: { hand: null } }));
  await mockSocial(page, { account, state });
  await page.addInitScript((n) => { localStorage.setItem('kyoto_competitive_profile_v1', JSON.stringify({ playerId: 'qa', displayName: n, rp: 70, bankroll: 5000, sessionsPlayed: 2, handsPlayed: 60, netBbTotal: 4 })); localStorage.setItem('pokerclub:name', n); }, name);
  await page.goto(BASE);
  await settle(page, 1200);

  const [edge, onSheet] = [16, 18];
  const onEdges = (what, b, left = true, right = true, by = edge) => check(at, b && (!left || Math.abs(b.left - by) <= 1.5) && (!right || Math.abs(w - b.right - by) <= 1.5), `${what} stands on the edges of ${by}px (${b ? `${b.left.toFixed(1)}, ${(w - b.right).toFixed(1)}` : 'missing'})`);
  const common = (m, view) => {
    check(at, m.wide <= w, `${view}: nothing scrolls sideways (${m.wide})`);
    check(at, m.pushed === 0, `${view}: the lobby cannot be pushed sideways (${m.pushed}px)`);
    check(at, !m.small.length, `${view}: 44px for a finger: ${m.small.join(', ')}`);
    onEdges(`${view}: the club sign`, m.brand, true, false);
    onEdges(`${view}: the player`, m.profile, false, true);
    if (m.nav) {
      onEdges(`${view}: the switch`, m.nav);
      check(at, Math.abs(m.nav.height / 2 - m.mark.height / 2 - (m.mark.top - m.nav.top)) <= 0.5 && Math.abs(m.mark.top - m.nav.top - 3) <= 0.5, `${view}: plate and switch have one centre, 3px apart`);
    }
    if (m.tabs) {
      check(at, m.tabs.left === 0 && m.tabs.right === w && Math.abs(m.tabs.bottom - h) <= 0.5, `${view}: the destinations are flush with the screen`);
      check(at, !m.strip.length, `${view}: the strip of the destinations is one flat colour (${m.strip.join(' ')})`);
      // The line of the home bar ends 13px above the edge of the screen.
      check(at, h - m.tabPoint >= (home ? 13 + 4 : 4), `${view}: the point keeps clear of the home bar (${(h - m.tabPoint).toFixed(1)}px above the edge)`);
      check(at, m.tabs.height === 56 + home && Math.abs(m.tabIcon.top - m.tabs.top - (h - m.tabPoint)) <= 1, `${view}: picture, word and point stand in the middle of the strip (${(m.tabIcon.top - m.tabs.top).toFixed(1)}px above, ${(h - m.tabPoint).toFixed(1)}px below, strip ${m.tabs.height}px)`);
    }
  };
  const sheet = (m, view) => {
    const s = m.sheet;
    check(at, s && s.left <= 0 && s.right >= w && Math.abs(s.bottom - h) <= 0.5 && s.radius === 24 && s.foot === 0, `${view}: the sheet is docked, round only above`);
    for (const t of m.lines) {
      // The curve at the height of the first letters: how far it reaches in from the side.
      const down = t.top - s.top;
      const curve = down >= s.radius ? 0 : s.radius - Math.sqrt(Math.max(0, s.radius ** 2 - (s.radius - down) ** 2));
      check(at, t.left - s.left - curve >= 14 && s.right - t.right - curve >= 14, `${view}: "${t.text}" keeps clear of the corner`);
    }
  };

  /* Below cards and chips, where the line was crossed once, stands the most air: 12px on a table 355px wide and more. */
  const onCloth = (m, view) => check(at, m.cloth.wide < 200 || (m.cloth.above >= 3 && m.cloth.below >= (m.cloth.wide >= 355 ? 12 : m.cloth.wide * 0.025)), `${view}: nothing touches the line on the cloth (${m.cloth.above.toFixed(1)}px above, ${m.cloth.below.toFixed(1)}px below, table ${m.cloth.wide}px)`);

  let m = await measure(page);
  common(m, 'casual');
  onCloth(m, 'casual');
  sheet(m, 'casual');
  onEdges('the status line', m.today, true, true, onSheet);
  onEdges('the main button', m.cta, true, true, onSheet);
  onEdges('the own table', m.pair, true, true, onSheet);
  check(at, m.cta.height === 52 && m.ghosts.every((g) => g.height === 46) && Math.abs(m.ghosts[0].width - m.ghosts[1].width) <= 1, `one large button, two small equal ones (${m.cta.height}, ${JSON.stringify(m.ghosts)})`);
  const loudest = Math.max(...m.lines.map((l) => l.size));
  check(at, m.lines.filter((l) => l.size === loudest && l.weight >= 650).map((l) => l.text).join() === 'Öffentlicher Runde beitreten', 'the main button has the largest type in the sheet');
  check(at, !m.h2.includes('Heute'), 'no heading "Heute" in sight');
  if (who === 'player') check(at, m.lines.some((l) => l.text === 'Tages-Challenge geschafft') && m.lines.some((l) => l.text === '+2 RP'), 'the challenge of the day is one line with what it brought');

  if (account !== GUEST) {
    await page.locator('[data-qa="mode-competitive"]').tap();
    await settle(page, 700);
    m = await measure(page);
    common(m, 'competitive');
    sheet(m, 'competitive');
    onCloth(m, 'competitive');
    onEdges('the stakes', m.tall, true, true, onSheet);
    onEdges('"Platz nehmen"', m.cta, true, true, onSheet);
    check(at, Math.abs(m.tall.radius - m.tallMark.radius - (m.tallMark.top - m.tall.top)) <= 0.5, `stakes: outer corner is inner corner plus distance (${m.tall.radius}, ${m.tallMark.radius}, ${m.tallMark.top - m.tall.top})`);
  }
  for (const view of ['challenges', 'rangliste', 'shop']) {
    await page.locator(`[data-qa="mode-${view}"]`).tap();
    await settle(page, 700);
    common(await measure(page), view);
    const title = await page.locator('.lc-sheet-title').first().boundingBox();
    check(at, Math.abs(title.x - edge) <= 1.5, `${view}: the title stands on the edge (${title.x})`);
  }
  await page.locator('[data-qa="tab-play"]').tap();
  await settle(page, 700);
  for (const [open, step] of [['casual-create-open', 'create'], ['casual-join-open', 'join']]) {
    if (await page.locator('[data-qa="mode-casual"]').getAttribute('aria-current') !== 'page') await page.locator('[data-qa="mode-casual"]').tap();
    await settle(page, 500);
    await page.locator(`[data-qa="${open}"]`).tap();
    await settle(page, 800);
    m = await measure(page);
    common(m, step);
    sheet(m, step);
    check(at, !m.tabs, `${step}: the destinations leave`);
    await page.locator('.lc-dock-wrap [data-qa$="-back"]').first().tap();
    await settle(page, 600);
  }
  check(at, !page.errors.length, page.errors.join(' | '));
  await page.context().close();
}
const jobs = sizes.flatMap(([w, h]) => PEOPLE.map((p) => [w, h, p]));
const count = jobs.length;
await Promise.all(Array.from({ length: Number(process.env.QA_LANES ?? 4) }, async () => { for (let j = jobs.shift(); j; j = jobs.shift()) await run(...j).catch((e) => check(`${j[0]}x${j[1]} ${j[2].who}`, false, String(e).split('\n').slice(0, 3).join(' '))); }));
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : `\nok, ${count} lobbies measured`);
process.exit(fails.length ? 1 : 0);
