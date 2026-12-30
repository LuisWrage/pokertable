/** Runs in the page: text on text, text running into text, cut text, text leaving the screen. */
export const textAudit = () => {
  const vw = innerWidth, vh = innerHeight, out = [];
  const leaves = [];
  const root = document.querySelector('[data-qa="competitive-lobby"], [data-qa="lobby"], main, #root');
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const n = walker.currentNode;
    if (!n.textContent.trim()) continue;
    const el = n.parentElement;
    let op = 1, hidden = false;
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || cs.display === 'none' || (cs.position === 'absolute' && e.clientWidth <= 2 && e.clientHeight <= 2)) hidden = true; op *= Number(cs.opacity); }
    if (hidden || op < 0.1 || el.closest('.kyoto-sr-only, .lc-sr, [class*="sr-only"]')) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) {
      if (r.width < 1 || r.height < 1 || r.bottom < 0 || r.top > vh) continue;
      // What a scrolling ancestor clips away is not on screen.
      let x = r.left, y = r.top, rr = r.right, b = r.bottom;
      for (let e = el.parentElement; e && e !== document.documentElement; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.overflowY === 'visible' && cs.overflowX === 'visible') continue;
        const c = e.getBoundingClientRect();
        // Half a word behind an edge that does not scroll: nobody can bring it back.
        const lost = Math.max(c.left - x, rr - c.right);
        if (/hidden|clip/.test(cs.overflowX) && cs.textOverflow !== 'ellipsis' && lost > 1.5 && Math.min(rr, c.right) - Math.max(x, c.left) > 1.5) out.push(`"${n.textContent.trim().slice(0, 22)}" loses ${Math.round(lost)}px at the edge`);
        if (cs.overflowX !== 'visible') { x = Math.max(x, c.left); rr = Math.min(rr, c.right); }
        if (cs.overflowY !== 'visible') { y = Math.max(y, c.top); b = Math.min(b, c.bottom); }
      }
      if (rr - x < 1 || b - y < 1) continue;
      leaves.push({ t: n.textContent.trim().slice(0, 22), el, x, y, r: rr, b });
    }
  }
  for (const l of leaves) if (l.x < -0.5 || l.r > vw + 0.5 || l.b > vh + 0.5) out.push(`"${l.t}" leaves the screen (${Math.round(l.x)}..${Math.round(l.r)} x ${Math.round(l.y)}..${Math.round(l.b)})`);
  for (let i = 0; i < leaves.length; i++) for (let j = i + 1; j < leaves.length; j++) {
    const a = leaves[i], b = leaves[j];
    if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue;
    // Glyph boxes carry line-height air above and below: count an overlap from 3px in both directions.
    const ox = Math.min(a.r, b.r) - Math.max(a.x, b.x), oy = Math.min(a.b, b.b) - Math.max(a.y, b.y);
    if (ox > 1.5 && oy > 3) out.push(`"${a.t}" lies on "${b.t}" (${Math.round(ox)}x${Math.round(oy)}px)`);
    // Run together: same line, less than 4px apart and not siblings of one phrase.
    else if (oy > 6 && ox <= 1.5 && ox > -4 && a.el.parentElement !== b.el.parentElement && !a.el.parentElement.contains(b.el) && !b.el.parentElement.contains(a.el)) out.push(`"${a.t}" runs into "${b.t}" (${Math.round(-ox)}px apart)`);
  }
  for (const el of root.querySelectorAll('*')) {
    if (el.children.length || !el.textContent.trim() || (el.clientWidth <= 2 && el.clientHeight <= 2)) continue;
    const cs = getComputedStyle(el);
    if (cs.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1) out.push(`"${el.textContent.trim().slice(0, 22)}" is cut (${el.scrollWidth} > ${el.clientWidth})`);
  }
  return [...new Set(out)];
};
