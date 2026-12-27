/**
 * After a large win: what stands beside the own seat (the gain, the hand strength) lies on nothing else.
 *   node scripts/qa/beside-seat.mjs [WxH,...] [tag]
 * Nine seats, because there the next stools stand closest. The hand strength is measured as played and in its longest words.
 */
import { atRest, launch, openPage, shot } from './harness.mjs';
import { TABLE } from './scenes/table.mjs';

const sizes = (process.argv[2] ?? '360x640,393x660,667x375,734x343,844x390,768x1024,1024x694,1280x633,1366x768,1440x900').split(',').map((s) => s.split('x').map(Number));
const tag = process.argv[3] ?? 'beside-seat';
const LONG = ['Full House', 'Siebenen voll Sechsen'];
/** [what it is, name and detail of the hand, whether the gain is small change (winLook.ts)] */
const CASES = [['as played'], ['long', LONG], ['short', ['Straight', 'bis Ass']], ['long-small', LONG, true]];

/** Runs in the page: every pair that touches. */
const LOOK = () => {
  /** What is seen of a text, line by line: digits and capitals, without the empty part above and below them. */
  const text = (el) => {
    const out = [];
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(node);
      const size = parseFloat(getComputedStyle(node.parentElement).fontSize);
      for (const b of range.getClientRects()) {
        const middle = (b.top + b.bottom) / 2;
        if (b.width > 1) out.push({ left: b.left, right: b.right, top: middle - size * 0.36, bottom: middle + size * 0.36 });
      }
    }
    return out;
  };
  const seen = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const all = (css) => [...document.querySelectorAll(css)].filter(seen);
  const mine = [
    ...all('[data-qa="hero-win-plus"]').flatMap((el) => text(el).map((box) => ({ of: 'gain', box }))),
    ...all('[data-qa="hand-readout"]').flatMap((el) => text(el).map((box) => ({ of: 'hand strength', box }))),
  ];
  const others = [
    ...all('[data-qa="seat"] .kyoto-seat-body').map((el) => ({ of: `stool of ${el.textContent.slice(0, 24)}`, round: el.getBoundingClientRect() })),
    ...all('[data-qa="croupier-tap"], [data-qa="share-hand"], .kyoto-leaderboard, .kyoto-card-slot').map((el) => ({ of: el.dataset.qa ?? el.className, box: el.getBoundingClientRect() })),
  ];
  const lies = (a, { box: b, round: r }) => {
    if (!r) return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const [x, y] = [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
    return Math.hypot(Math.max(a.left - x, x - a.right, 0), Math.max(a.top - y, y - a.bottom, 0)) < r.width / 2;
  };
  const out = [];
  for (const m of mine) {
    for (const o of others) if (lies(m.box, o)) out.push(`the ${m.of} lies on ${o.of}`);
    if (m.of === 'gain') for (const n of mine) if (n.of !== 'gain' && lies(m.box, n)) out.push('the gain lies on the hand strength');
    if (m.box.left < 0 || m.box.right > innerWidth || m.box.bottom > innerHeight) out.push(`the ${m.of} leaves the screen`);
  }
  for (const of of ['gain', 'hand strength', 'croupier-tap', 'share-hand']) if (![...mine, ...others].some((x) => x.of === of)) out.push(`no ${of} to be seen`);
  return [...new Set(out)];
};

const fails = [];
const browser = await launch();
for (const [w, h] of sizes) {
  const page = await TABLE['table-allin-9']({ open: (more = {}) => openPage(browser, { w, h, dpr: w > 1000 ? 1 : 2, ...more }), picture: async () => {} });
  for (const [name, hand, small] of CASES) {
    if (hand) {
      await page.evaluate(([label, detail, isSmall]) => {
        document.querySelector('[data-qa="hand-readout"] .kyoto-hand-label').textContent = label;
        document.querySelector('[data-qa="hand-readout"] .kyoto-hand-detail').textContent = detail;
        if (!isSmall) return;
        document.querySelector('[data-qa="hero-win-plus"]').classList.replace('is-own', 'is-own-small');
        document.querySelector('.has-win')?.classList.replace('has-win', 'has-small-win');
      }, [...hand, !!small]);
    }
    await atRest(page);
    const bad = await page.evaluate(LOOK);
    const id = `${w}x${h} ${name}`;
    console.log(`${bad.length ? 'FAIL' : 'ok  '} ${id}${bad.length ? `: ${bad.join(', ')}` : ''}`);
    fails.push(...bad);
    if (name !== 'short') await shot(page, `${tag}/${w}x${h}${name === 'as played' ? '' : `-${name}`}`);
  }
  await page.context().close();
}
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nAll clear');
process.exit(fails.length ? 1 : 0);
