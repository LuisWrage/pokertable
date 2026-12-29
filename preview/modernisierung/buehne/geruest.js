/**
 * The frame of a draft: one page, four phone screens, the same real room and table in every draft.
 *   entwurf-x.html            all four side by side
 *   entwurf-x.html?s=table    one screen (lobby, create, table, summary), filling the window
 *   &size=375x667             the small iPhone
 * The draft brings <template id="lobby">, "create", "table" and "summary" with everything around the table, and all
 * styles. This file puts floor, table and the texts on the table behind it.
 */
(() => {
  const q = new URLSearchParams(location.search);
  const ORDER = ['lobby', 'create', 'table', 'summary'];
  const one = q.get('s');
  if (!one) {
    const size = q.get('size') ?? '393x852';
    const [w, h] = size.split('x');
    document.body.className = 'uebersicht';
    document.body.innerHTML = ORDER.map((s) => `<iframe src="?s=${s}&size=${size}" width="${w}" height="${h}" title="${s}"></iframe>`).join('');
    const css = document.createElement('style');
    css.textContent = 'body.uebersicht{display:flex;gap:20px;flex-wrap:wrap;margin:0;padding:20px;background:#26272a;overflow:auto}body.uebersicht iframe{border:0;border-radius:44px;flex:none}';
    document.head.append(css);
    return;
  }
  const size = q.get('size') ?? (innerHeight / innerWidth < 1.95 ? '375x667' : '393x852');
  const [W, H] = size.split('x').map(Number);
  const data = window.BUEHNE[size];
  const screen = document.createElement('div');
  screen.className = `screen screen-${one}${size === '375x667' ? ' is-small' : ''}`;
  const k = Math.min(innerWidth / W, innerHeight / H);
  screen.style.cssText = `width:${W}px;height:${H}px;position:absolute;left:50%;top:50%;overflow:hidden;transform:translate(-50%,-50%) scale(${k});--safe-top:${data.safe[0]}px;--safe-bottom:${data.safe[2]}px`;
  const layer = (cls, file) => {
    const el = document.createElement('div');
    el.className = cls;
    el.style.cssText = `position:absolute;inset:0;background:url("buehne/${file}-${size}.webp") 0 0/100% 100% no-repeat;pointer-events:none`;
    return el;
  };
  screen.append(layer('boden', one === 'table' ? 'boden-tisch' : 'boden-lobby'));
  const room = { lobby: 'raum-lobby', create: 'raum-create', table: 'tisch', summary: null }[one];
  if (room && !(one === 'create' && size === '375x667')) {
    const stage = layer('raum', room);
    for (const t of data.texts[one] ?? []) {
      const s = document.createElement('span');
      s.className = `t t-${t.k}${t.fold ? ' is-fold' : ''}${t.hero ? ' is-hero' : ''}`;
      s.style.cssText = `position:absolute;left:${t.x}px;top:${t.y}px;transform:translate(-50%,-50%);white-space:nowrap;line-height:1.2;font-size:${t.size}px;font-weight:${t.weight}`;
      if (t.k === 'pot') s.innerHTML = '<span class="t-label">Pot</span> <b>40</b>';
      else s.textContent = t.t;
      if (t.k === 'name') s.style.cssText += `;max-width:${Math.max(t.w, 33)}px;overflow:hidden;text-overflow:ellipsis`;
      stage.append(s);
    }
    screen.append(stage);
  }
  const ui = document.createElement('div');
  ui.className = 'ui';
  ui.style.cssText = 'position:absolute;inset:0';
  ui.append(document.getElementById(one).content.cloneNode(true));
  screen.append(ui);
  document.body.append(screen);
  document.dispatchEvent(new CustomEvent('screen', { detail: { name: one, screen } }));
})();
