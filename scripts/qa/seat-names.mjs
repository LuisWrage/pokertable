/**
 * Name, stack and state line stay on the ivory disc of their stool, in every window and at every browser zoom
 * (a zoomed page is a smaller window to the browser), and the type keeps one share of the stool's width per layout. On a
 * phone held upright it stops at 12px, also while the table steps back for the bet, and leaves lines out instead, the name last.
 *   node scripts/qa/seat-names.mjs [WxH[f],...] [seats,...] [tag]        f: a mouse, as on a zoomed desktop page
 */
import { launch, openPage, MockRoom, BASE, raiseThenFold, settle, shot } from './harness.mjs';

// 1366x768 and 1920x1080 at 80 to 200 %, a narrow window beside another one, tablets and phones both ways up.
const SIZES = '1366x768f,1708x960f,1093x614f,911x512f,683x384f,1920x1080f,2400x1350f,1280x720f,960x540f,700x900f,1024x768,768x1024,320x568,360x640,375x667,393x852,440x956,667x375,844x390,956x440';
const arg = (i, all) => (!process.argv[i] || process.argv[i] === 'all' ? all : process.argv[i]);
const sizes = arg(2, SIZES).split(',').map((s) => ({ w: parseInt(s, 10), h: parseInt(s.split('x')[1], 10), mouse: s.endsWith('f') }));
const counts = arg(3, '6,9').split(',').map(Number);
const tag = process.argv[4] ?? 'seat-names';
/** Where the ivory face ends and the rim begins, as a share of the radius of the stool. */
const DISC = 0.835;
/** Smallest name upright (px, DESIGN.md chapter 10). */
const SMALLEST = 12;
const NAMES = ['Wolfgang Amadeus', 'MMMMMMMMMMMMMMMM', 'Dr. Friederike W.', 'Jo', 'Maximilian-Alexan', 'Benedikt', 'Li', 'Kenji'].map((n) => n.slice(0, 16));
/** Everything a stool can carry besides a name: a line above it, a line below it, the longest numbers. */
const EXTRAS = [
  { isHost: true, stack: 999999 },
  { title: 'title_quiet_shark', stack: 880, lastActionLabel: 'Straight Flush' },
  { stack: 123456, lastActionLabel: 'High Card' },
  { status: 'folded', stack: 1234567, competitive: { isAfk: true } },
  { status: 'allin', stack: 0 },
  { status: 'away', stack: 999999 },
  { title: 'title_quiet_shark', status: 'folded', stack: 98765 },
  { status: 'sitting_out', stack: 12345678 },
  { status: 'active', stack: 1234567, lastActionLabel: 'Royal Flush' },
];
const fails = [];

/** Every line of every stool: the share of the radius its farthest corner reaches, and its type size. */
const measure = (page) => page.evaluate(() => [...document.querySelectorAll('[data-qa="seat"]')].flatMap((seat) => {
  const s = seat.querySelector('.kyoto-seat-body').getBoundingClientRect();
  const cx = s.left + s.width / 2, cy = s.top + s.height / 2;
  const words = seat.querySelector('.kyoto-stool-text');
  const scale = words.getBoundingClientRect().width / words.offsetWidth;
  if (!seat.querySelector('.kyoto-player-name').getClientRects().length) (window.__nameless ??= []).push(words.innerText);
  return [...seat.querySelectorAll('.kyoto-stool-text > *')].filter((el) => el.getClientRects().length).map((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const t = range.getBoundingClientRect(), b = el.getBoundingClientRect();
    const left = Math.max(t.left, b.left), right = Math.min(t.right, b.right);
    const px = parseFloat(getComputedStyle(el).fontSize) * scale;
    // The letters themselves, without the air of the line above capitals and below the baseline.
    const mid = (t.top + t.bottom) / 2, half = px * 0.38;
    const reach = Math.max(...[left, right].flatMap((x) => [mid - half, mid + half].map((y) => Math.hypot(x - cx, y - cy)))) / (s.width / 2);
    return { line: el.className.split(' ')[0].replace('kyoto-', ''), text: el.innerText.replace(/\s+/g, ' '), px, share: px / s.width, d: Math.round(s.width), reach };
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
  const raise = page.locator('.m-room [data-action="open-raise"]').first();
  if (await raise.count()) {
    await raise.tap();
    await settle(page, 900);
    lines.push(...(await measure(page)));
    await shot(page, `${tag}/${id}-raise`);
  }
  const layout = await page.evaluate(() => (document.querySelector('.kyoto-stage.is-portrait') ? 'portrait' : document.querySelector('.hud-room.is-mobile-landscape') ? 'landscape' : 'table'));
  const out = lines.filter((l) => l.reach > DISC);
  const worst = lines.reduce((a, b) => (b.reach > a.reach ? b : a));
  const names = lines.filter((l) => l.line === 'player-name');
  const share = names[0].share;
  const held = (n) => layout === 'portrait' && Math.abs(n.px - SMALLEST) < 0.1;
  const free = names.find((n) => !held(n));
  if (free && !shares.has(layout)) shares.set(layout, free.share);
  const drift = names.some((n) => !held(n) && Math.abs(n.share / shares.get(layout) - 1) > 0.02);
  const small = layout === 'portrait' ? names.filter((n) => n.px < SMALLEST - 0.1) : [];
  const nameless = [...new Set(await page.evaluate(() => window.__nameless ?? []))];
  const ok = !out.length && !drift && !small.length && !nameless.length && !page.errors.length;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${id} ${layout} stool ${names[0].d}px name ${names[0].px.toFixed(1)}px = ${(share * 100).toFixed(1)} %, widest "${worst.text}" (${worst.line}) reaches ${(worst.reach * 100).toFixed(0)} %${drift ? ` DRIFT from ${(shares.get(layout) * 100).toFixed(1)} %` : ''}${small.length ? ` SMALL ${Math.min(...small.map((n) => n.px)).toFixed(1)}px` : ''}${out.map((l) => ` | ${l.line} "${l.text}" ${(l.reach * 100).toFixed(0)} %`).join('')} ${nameless.length ? ` | no name beside "${nameless.join('", "')}"` : ''} ${page.errors.slice(0, 1)}`);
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
