/**
 * The shape of every pane, of glass or solid (the menu of the lobby): it is docked flush to the foot of the screen or it
 * floats clear of all its edges, a corner inside a corner runs parallel to it, and no letter stands in the round of a corner.
 * Where one of a few is chosen, the plate lies under the chosen one.
 * (.claude/rules/kyoto-visual-lock.md, "Material and colour")
 */

/** Smaller glass is a capsule or a rail with round ends: nothing in it has a corner of its own. */
const PANE = { width: 150, height: 84 };
/** Panes without glass. */
const SOLID = '.lc-dock-wrap';
/** Least air between a floating pane and the edge of the screen. */
const CLEAR = 8;

const read = ({ PANE, CLEAR, SOLID }) => {
  const [W, H] = [innerWidth, innerHeight];
  const px = (v) => parseFloat(v) || 0;
  const painted = (cs) => !/[,/] 0\)$/.test(cs.backgroundColor) || cs.backgroundImage !== 'none' || cs.boxShadow !== 'none' || px(cs.borderTopWidth) > 0;
  const seen = (el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  const name = (el) => el.dataset.qa ?? (el.className?.toString().split(' ')[0] || el.tagName.toLowerCase());
  const round = (cs) => [px(cs.borderTopLeftRadius), px(cs.borderTopRightRadius), px(cs.borderBottomLeftRadius), px(cs.borderBottomRightRadius)];

  /** Rolled out of a list that scrolls, or on its way out at the soft edge of one. */
  const cut = (el, r) => {
    for (let e = el.parentElement; e; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.overflowY === 'visible' || e.scrollHeight <= e.clientHeight + 1) continue;
      const list = e.getBoundingClientRect();
      const soft = cs.maskImage === 'none' ? 0 : 28;
      if (r.top < list.top - 1 || r.bottom > list.bottom - soft + 1) return true;
    }
    return false;
  };

  const panes = [];
  for (const el of document.querySelectorAll('body *')) {
    if (!seen(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < PANE.width) continue;
    for (const part of [null, '::before']) {
      const cs = getComputedStyle(el, part);
      const glass = cs.backdropFilter && cs.backdropFilter !== 'none';
      if ((part && cs.content === 'none') || !(glass || (!part && el.matches(SOLID)))) continue;
      const box = part
        ? { left: r.left + px(cs.left), right: r.right - px(cs.right), top: r.top + px(cs.top), bottom: r.bottom - px(cs.bottom) }
        : { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      const corners = round(cs);
      const height = box.bottom - box.top;
      if (height < PANE.height || Math.max(...corners) * 2 >= height || Math.max(...corners) === 0) continue;
      panes.push({ el, box, corners });
    }
  }

  const wrong = [];
  for (const { el, box, corners } of panes) {
    const at = name(el);
    const docked = box.bottom >= H - 1;
    if (docked) {
      if (box.left > 0.5 || box.right < W - 0.5) wrong.push(`${at} is docked but ends ${Math.round(box.left)} and ${Math.round(W - box.right)}px before the sides`);
      if (corners[2] || corners[3]) wrong.push(`${at} is docked and still round below`);
    } else {
      const air = { left: box.left, top: box.top, right: W - box.right, bottom: H - box.bottom };
      for (const [side, d] of Object.entries(air)) if (d < CLEAR - 0.5) wrong.push(`${at} floats ${d.toFixed(1)}px from the ${side} edge`);
    }
    const [tl, tr, bl, br] = corners;
    /* Each corner as if it were the upper left one: how far something stands from both of its sides. */
    const views = [
      ['upper left', tl, (r) => [r.left - box.left, r.top - box.top], 0],
      ['upper right', tr, (r) => [box.right - r.right, r.top - box.top], 1],
      ['lower left', bl, (r) => [r.left - box.left, box.bottom - r.bottom], 2],
      ['lower right', br, (r) => [box.right - r.right, box.bottom - r.bottom], 3],
    ];
    for (const inner of el.querySelectorAll('button, a, input, .rail, img, p, h2, h3, span, dt, dd')) {
      if (!seen(inner)) continue;
      const cs = getComputedStyle(inner);
      const letters = [...inner.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
      const plate = inner.matches('button, a, input, .rail') && painted(cs);
      if (!letters && !plate) continue;
      let r = inner.getBoundingClientRect();
      if (!plate) { const range = document.createRange(); range.selectNodeContents(inner); r = range.getBoundingClientRect(); }
      if (r.width < 8 || r.height < 8 || r.bottom > H + 1 || cut(inner, r)) continue;
      const own = plate ? round(cs) : [0, 0, 0, 0];
      for (const [where, R, away, i] of views) {
        const [dx, dy] = away(r);
        if (dx < -1 || dy < -1 || dx >= R || dy >= R) continue;
        const ri = Math.min(own[i], r.height / 2, r.width / 2);
        // The point of the inner corner on its diagonal, and its distance to the round of the outer one.
        const k = ri * (1 - Math.SQRT1_2);
        const [x, y] = [dx + k, dy + k];
        const gap = x < R && y < R ? R - Math.hypot(R - x, R - y) : Math.min(dx, dy);
        const even = Math.min(dx, dy);
        const what = `${name(inner)} "${(inner.textContent || inner.placeholder || '').trim().slice(0, 20)}"`;
        // A rail or a capsule with round ends has no corner that could run parallel.
        const cornered = plate && ri < Math.min(r.height, r.width) / 2 - 1;
        if (cornered && Math.abs(dx - dy) <= 6 && (gap < even - 3 || gap > even + 5)) wrong.push(`${at}: ${what} is not parallel to the ${where} corner: ${gap.toFixed(1)}px there, ${even.toFixed(1)}px at the side`);
        else if (gap < 5) wrong.push(`${at}: ${what} stands in the round of the ${where} corner (${gap.toFixed(1)}px)`);
      }
    }
  }
  for (const mark of document.querySelectorAll('.rail-mark')) {
    const chosen = mark.parentElement.querySelector('[aria-checked="true"], [aria-pressed="true"], [aria-current="page"]');
    if (!chosen || !seen(chosen) || !seen(mark)) continue;
    const [plate, cell] = [mark, chosen].map((el) => el.getBoundingClientRect());
    if (plate.height < cell.height * 0.7 || plate.width < cell.width * 0.7) wrong.push(`${name(mark.parentElement)}: the plate of the choice is ${Math.round(plate.width)}x${Math.round(plate.height)}px under a cell of ${Math.round(cell.width)}x${Math.round(cell.height)}px`);
  }
  return { panes: panes.map(({ el, box, corners }) => `${name(el)} ${[box.left, box.top, W - box.right, H - box.bottom].map((v) => Math.round(v)).join('/')} r${[...new Set(corners)].join('|')}`), wrong: [...new Set(wrong)] };
};

/** What is out of form on the page as it stands, one line each. */
export async function outOfForm(page) {
  const { panes, wrong } = await page.evaluate(read, { PANE, CLEAR, SOLID });
  if (process.env.QA_PANES) console.log(panes.join('\n'));
  return wrong;
}
