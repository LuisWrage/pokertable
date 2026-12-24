/**
 * Name, stack and state line stay inside the dark disc of their stool, in every window and at every browser zoom
 * (a zoomed page is a smaller window to the browser), and the type keeps one share of the stool's width per layout.
 *   node scripts/qa/seat-names.mjs [WxH[f],...] [seats,...] [tag]        f: a mouse, as on a zoomed desktop page
 */
import { launch, openPage, MockRoom, BASE, raiseThenFold, settle, shot } from './harness.mjs';

// 1366x768 and 1920x1080 at 80 to 200 %, a narrow window beside another one, tablets and phones both ways up.
const SIZES = '1366x768f,1708x960f,1093x614f,911x512f,683x384f,1920x1080f,2400x1350f,1280x720f,960x540f,700x900f,1024x768,768x1024,360x640,375x667,393x852,440x956,667x375,844x390,956x440';
const arg = (i, all) => (!process.argv[i] || process.argv[i] === 'all' ? all : process.argv[i]);
const sizes = arg(2, SIZES).split(',').map((s) => ({ w: parseInt(s, 10), h: parseInt(s.split('x')[1], 10), mouse: s.endsWith('f') }));
const counts = arg(3, '6,9').split(',').map(Number);
const tag = process.argv[4] ?? 'seat-names';
/** Where the wood of stool-topdown.webp begins, as a share of its radius. */
const DISC = 0.8;
const NAMES = ['Wolfgang Amadeus', 'MMMMMMMMMMMMMMMM', 'Dr. Friederike W.', 'Jo', 'Maximilian-Alexan', 'Benedikt', 'Li', 'Kenji'].map((n) => n.slice(0, 16));
/** Everything a stool can carry besides a name: a line above it, a line below it, the longest numbers. */
const EXTRAS = [
  { isHost: true, stack: 999999 },
  { title: 'title_quiet_shark', stack: 880, lastActionLabel: 'Straight Flush' },
  { isExplicitBot: true, stack: 123456, lastActionLabel: 'High Card' },
  { status: 'folded', stack: 1234567, competitive: { isAfk: true } },
  { status: 'allin', stack: 0 },
  { status: 'away', stack: 999999 },
  { title: 'title_quiet_shark', status: 'folded', stack: 98765 },
  { status: 'sitting_out', stack: 12345678 },
  { status: 'active', stack: 1234567, lastActionLabel: 'Royal Flush' },
];
const fails = [];

/** Every line of every stool (the BOT plate is pinned on the rim on purpose): the share of the radius its farthest corner reaches, and its type size. */
const measure = (page) => page.evaluate(() => [...document.querySelectorAll('[data-qa="seat"]')].flatMap((seat) => {
  const s = seat.querySelector('.kyoto-seat-body').getBoundingClientRect();
  const cx = s.left + s.width / 2, cy = s.top + s.height / 2;
  const scale = s.width / seat.offsetWidth;
  return [...seat.querySelectorAll('.kyoto-stool-text > :not(.kyoto-classic)')].filter((el) => el.getClientRects().length).map((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const t = range.getBoundingClientRect(), b = el.getBoundingClientRect();
    const left = Math.max(t.left, b.left), right = Math.min(t.right, b.right);
    const px = parseFloat(getComputedStyle(el).fontSize);
    // The letters themselves, without the air of the line above capitals and below the baseline.
    const mid = (t.top + t.bottom) / 2, half = px * scale * 0.38;
    const reach = Math.max(...[left, right].flatMap((x) => [mid - half, mid + half].map((y) => Math.hypot(x - cx, y - cy)))) / (s.width / 2);
    return { line: el.className.split(' ')[0].replace('kyoto-', ''), text: el.innerText.replace(/\s+/g, ' '), px, share: px / seat.offsetWidth, d: seat.offsetWidth, reach };
  });
}));

const browser = await launch();
/** Layout -> share of the first window measured in it. */
const shares = new Map();
async function scene({ w, h, mouse }, seats) {
  const id = `${seats}max-${w}x${h}${mouse ? '-mouse' : ''}`;
  const room = await new MockRoom({ seats, names: NAMES, sb: 50, bb: 100, stack: 123450 }).init();
  const page = await openPage(browser, { w, h, dpr: 2, ...(mouse ? { touch: false } : {}) });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForSelector('.kyoto-stage', { timeout: 15000 });
  await room.fill(0);
  await room.seatHero(0, 'Konstantin-Emil');
  await settle(page, 700);
  const before = await measure(page);
  await room.start();
  await room.runTo(0, raiseThenFold(250));
  await settle(page, 1700);
  const lines = [...before, ...(await measure(page))];
  await shot(page, `${tag}/${id}`);
  room.patch = (state) => ({ ...state, seats: state.seats.map((seat, i) => seat && { ...seat, ...EXTRAS[i] }) });
  room.resend();
  await settle(page, 1500);
  lines.push(...(await measure(page)));
  const bb = page.locator('[data-qa="bb-toggle"]').first();
  await (await page.evaluate(() => matchMedia('(pointer: coarse)').matches) ? bb.tap() : bb.click());
  await settle(page, 300);
  lines.push(...(await measure(page)));
  await shot(page, `${tag}/${id}-extras`);
  const layout = await page.evaluate(() => (document.querySelector('.kyoto-stage.is-portrait') ? 'portrait' : document.querySelector('.hud-room.is-mobile-landscape') ? 'landscape' : 'table'));
  const out = lines.filter((l) => l.reach > DISC);
  const worst = lines.reduce((a, b) => (b.reach > a.reach ? b : a));
  const names = lines.filter((l) => l.line === 'player-name');
  const share = names[0].share;
  if (!shares.has(layout)) shares.set(layout, share);
  const drift = names.some((n) => Math.abs(n.share / shares.get(layout) - 1) > 0.02);
  const ok = !out.length && !drift && !page.errors.length;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${id} ${layout} stool ${names[0].d}px name ${names[0].px.toFixed(1)}px = ${(share * 100).toFixed(1)} %, widest "${worst.text}" (${worst.line}) reaches ${(worst.reach * 100).toFixed(0)} %${drift ? ` DRIFT from ${(shares.get(layout) * 100).toFixed(1)} %` : ''}${out.map((l) => ` | ${l.line} "${l.text}" ${(l.reach * 100).toFixed(0)} %`).join('')} ${page.errors.slice(0, 1)}`);
  if (!ok) fails.push(id);
  await page.context().close();
}
const jobs = sizes.flatMap((size) => counts.map((seats) => [size, seats]));
await Promise.all(Array.from({ length: Number(process.env.QA_LANES ?? 2) }, async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) await scene(...job);
}));
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nevery line stays inside its stool');
process.exit(fails.length ? 1 : 0);
