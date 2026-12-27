/**
 * After a large win: what stands beside the own seat (the gain, the hand strength) lies on nothing else, and what an opponent
 * wins ("+140") stands at every seat fully on the cloth or fully on the floor, never on the maple.
 *   node scripts/qa/beside-seat.mjs [WxH,...] [tag]
 * Nine seats, because there the next stools stand closest; the gains of the others also with six. The hand strength is measured as
 * played and in its longest words.
 */
import { createRequire } from 'node:module';
import { atRest, launch, openPage, shot } from './harness.mjs';
import { TABLE } from './scenes/table.mjs';

const sharp = createRequire(import.meta.url)('sharp');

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

/** A gain at the seat of every opponent, as the table writes it. */
const GAINS = [['140'], ['1,25', 'Mio']];
const SHOW_GAINS = ([amount, unit]) => {
  const digits = [...`${amount}${unit ? ` ${unit}` : ''}`].reduce((em, c) => em + (/\d/.test(c) ? 0.71 : /[.,]/.test(c) ? 0.28 : 0.33), 0.62);
  for (const el of document.querySelectorAll('.kyoto-win-at:not(.is-own)')) {
    el.innerHTML = `<div class="kyoto-win-plus tabular-nums is-other" style="--digits: ${digits}" data-qa="win-amount"><span class="kyoto-win-number">+${amount}${unit ? `<small class="kyoto-unit">${unit}</small>` : ''}</span></div>`;
  }
};
/** Runs in the page: where each of them stands, and what it lies on. */
const LOOK_AT_GAINS = () => {
  const seen = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const all = (css) => [...document.querySelectorAll(css)].filter(seen);
  const things = ['.kyoto-stage .kyoto-pcard', '.kyoto-card-slot', '[data-qa="winning-hand"]', '[data-qa="dealer-puck"]', '[data-qa="hand-readout"]', '[data-qa="croupier-tap"]', '[data-qa="share-hand"]', '[data-qa="sticker-trigger"]', '.kyoto-leaderboard', '.kyoto-turn-text']
    .flatMap((css) => all(css).map((el) => ({ of: css, box: el.getBoundingClientRect() })));
  const stools = all('[data-qa="seat"] .kyoto-seat-body').map((el) => ({ of: el.textContent.slice(0, 20), box: el.getBoundingClientRect() }));
  return all('[data-qa="win-amount"]').map((el) => {
    const { left, right, top, bottom } = el.getBoundingClientRect();
    const size = parseFloat(getComputedStyle(el).fontSize);
    const middle = (top + bottom) / 2;
    const a = { left, right, top: middle - size * 0.36, bottom: middle + size * 0.36 };
    const on = things.filter(({ box: b }) => a.left < b.right - 1.5 && b.left < a.right - 1.5 && a.top < b.bottom - 1.5 && b.top < a.bottom - 1.5).map(({ of }) => of);
    for (const { of, box: b } of stools) {
      const [x, y] = [(b.left + b.right) / 2, (b.top + b.bottom) / 2];
      if (Math.hypot(Math.max(a.left - x, x - a.right, 0), Math.max(a.top - y, y - a.bottom, 0)) < b.width / 2) on.push(`the stool ${of}`);
    }
    if (left < 2 || right > innerWidth - 2 || a.top < 2) on.push('the edge of the screen');
    if (size < 11) on.push(`nothing, but in ${size.toFixed(1)}px`);
    return { ...a, on: [...new Set(on)] };
  });
};
/** Share of light wood (brighter than anything on cloth and floor) behind a box of the picture. */
async function lightBehind(png, dpr, { left, right, top, bottom }) {
  const [x, y] = [Math.max(0, Math.round(left * dpr)), Math.max(0, Math.round(top * dpr))];
  const { data } = await sharp(png).extract({ left: x, top: y, width: Math.round((right - left) * dpr), height: Math.round((bottom - top) * dpr) }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let light = 0;
  for (let i = 0; i < data.length; i += 3) if (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2] > 120) light++;
  return light / (data.length / 3);
}
async function gainsOfOthers(page, size, seats) {
  const id = `${size} ${seats} seats`;
  for (const gain of GAINS) {
    await page.evaluate(SHOW_GAINS, gain);
    await atRest(page);
    await shot(page, `${tag}/${size}-gains-${seats}-${gain.length}`);
    const found = await page.evaluate(LOOK_AT_GAINS);
    const hide = await page.addStyleTag({ content: '[data-qa="win-amount"] { visibility: hidden; }' });
    const png = await page.screenshot();
    await hide.evaluate((el) => el.remove());
    const bad = found.length === seats - 1 ? [] : [`${found.length} gains instead of ${seats - 1}`];
    for (const [i, spot] of found.entries()) {
      const light = await lightBehind(png, await page.evaluate(() => devicePixelRatio), spot);
      // The thin line of the cloth may run through, wood may not.
      if (light > 0.08) spot.on.push(`light ground under ${Math.round(light * 100)} %`);
      if (spot.on.length) bad.push(`opponent ${i + 1} lies on ${spot.on.join(', ')}`);
    }
    console.log(`${bad.length ? 'FAIL' : 'ok  '} ${id}, everybody else +${gain.join(' ')}${bad.length ? `: ${bad.join('; ')}` : ''}`);
    fails.push(...bad);
  }
}

const fails = [];
const browser = await launch();
for (const [w, h] of sizes) {
  const ctx = { open: (more = {}) => openPage(browser, { w, h, dpr: w > 1000 ? 1 : 2, ...more }), picture: async () => {} };
  const page = await TABLE['table-allin-9'](ctx);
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
  await gainsOfOthers(page, `${w}x${h}`, 9);
  await page.context().close();
  const six = await TABLE['table-allin-6'](ctx);
  await gainsOfOthers(six, `${w}x${h}`, 6);
  await six.context().close();
}
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nAll clear');
process.exit(fails.length ? 1 : 0);
