/** Can everything be read? Every visible text against the pixels behind it (WCAG AA), every button against its name. */
import { createRequire } from 'node:module';

const sharp = createRequire(import.meta.url)('sharp');

/** Set back on purpose: switched off, drawn on the cloth, behind a closed door, folded, hidden until a drag. */
const SET_BACK = ':disabled, [aria-disabled="true"], [aria-hidden="true"], [inert], noscript, .is-locked, .is-folded, .kyoto-callout, .kyoto-croupier-dim, .lc-visually-hidden';

const readTexts = (SET_BACK) => {
  const out = { texts: [], nameless: [] };
  const opacityOf = (el) => { let o = 1; for (let e = el; e?.nodeType === 1; e = e.parentElement) o *= Number(getComputedStyle(e).opacity); return o; };
  /** On its way out at the soft edge of a list that scrolls: one more turn of the wheel and it stands in full light. */
  const goesOut = (el, r) => {
    for (let e = el.parentElement; e; e = e.parentElement) {
      if (e.scrollHeight <= e.clientHeight + 1 || getComputedStyle(e).maskImage === 'none') continue;
      const list = e.getBoundingClientRect();
      if (r.bottom > list.bottom - 28 || (e.scrollTop > 0 && r.top < list.top + 28)) return true;
    }
    return false;
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const el = walker.currentNode.parentElement;
    const text = walker.currentNode.textContent.trim();
    if (!text || !el.checkVisibility({ visibilityProperty: true }) || el.closest(SET_BACK)) continue;
    const range = document.createRange();
    range.selectNodeContents(walker.currentNode);
    const r = range.getBoundingClientRect();
    const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
    if (r.width < 4 || r.height < 4 || r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) continue;
    // Something else lies on top, or a scrolling list cuts it off.
    const top = document.elementsFromPoint(x, y).find((e) => !e.closest('.kyoto-z-puck'));
    const css = getComputedStyle(el);
    if (css.pointerEvents !== 'none' && top && !(top.contains(el) || el.contains(top))) continue;
    // A bet or a pot under an open window or Floppy's note: the text itself takes no taps, so what covers it is asked.
    const window = top?.closest('[role="dialog"], .croupier-note');
    if (window && !window.contains(el)) continue;
    if (goesOut(el, r)) continue;
    const opacity = opacityOf(el);
    if (opacity < 0.05 || /[,/] 0\)$/.test(css.color)) continue;
    const size = parseFloat(css.fontSize) * (el.offsetHeight ? el.getBoundingClientRect().height / el.offsetHeight || 1 : 1);
    out.texts.push({ text: text.slice(0, 40), what: el.className?.toString().split(' ')[0] || el.parentElement.className.toString().split(' ')[0], color: css.color, opacity, large: size >= 24 || (size >= 18.6 && Number(css.fontWeight) >= 700), box: { x: r.left, y: r.top, w: r.width, h: r.height } });
  }
  for (const b of document.querySelectorAll('button, a[href], input, [role="button"]')) {
    if (!b.checkVisibility({ visibilityProperty: true })) continue;
    const labelled = (b.getAttribute('aria-labelledby') ?? '').split(' ').some((id) => id && document.getElementById(id));
    if (!(b.getAttribute('aria-label') || b.textContent.trim() || b.title || b.labels?.length || labelled || b.querySelector('img[alt]:not([alt=""])'))) out.nameless.push(b.outerHTML.slice(0, 120));
  }
  return out;
};

/** Red, green, blue (0 to 255) and opacity of a computed colour: "rgb(244, 238, 229)", or "color(srgb 0.96 0.93 0.9 / 0.58)" for a mixed one. */
export function readColour(css) {
  const [r, g, b, a = 1] = css.match(/[\d.]+(e-?\d+)?/g).map(Number);
  return css.startsWith('color(') ? [r * 255, g * 255, b * 255, a] : [r, g, b, a];
}

const lum = ([r, g, b]) => [r, g, b].map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);

/** The texts below 4.5:1 (3:1 for large type) and the buttons without a name, one line each. */
export async function hardToRead(page) {
  const { texts, nameless } = await page.evaluate(readTexts, SET_BACK);
  const bare = await page.addStyleTag({ content: '*, *::before, *::after { color: transparent !important; text-shadow: none !important; transition: none !important; caret-color: transparent !important; }' });
  const { data, info } = await sharp(await page.screenshot({ scale: 'css' })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  await bare.evaluate((el) => el.remove());
  const found = new Map();
  for (const t of texts) {
    const sum = [0, 0, 0];
    let n = 0;
    for (let y = Math.floor(t.box.y); y < t.box.y + t.box.h; y++) for (let x = Math.floor(t.box.x); x < t.box.x + t.box.w; x++) {
      const at = (y * info.width + x) * info.channels;
      if (at + 2 < data.length) { for (let c = 0; c < 3; c++) sum[c] += data[at + c]; n++; }
    }
    const behind = sum.map((s) => s / n);
    const [r, g, b, a] = readColour(t.color);
    const seen = [r, g, b].map((v, i) => v * a * t.opacity + behind[i] * (1 - a * t.opacity));
    const [hi, lo] = [lum(seen), lum(behind)].sort((p, q) => q - p);
    const ratio = (hi + 0.05) / (lo + 0.05);
    if (ratio < (t.large ? 3 : 4.5)) found.set(t.what, { line: `.${t.what} "${t.text}" ${ratio.toFixed(1)}:1`, ratio: Math.min(ratio, found.get(t.what)?.ratio ?? 99) });
  }
  return [...[...found.values()].map((f) => f.line), ...nameless.map((h) => `no name: ${h}`)];
}
