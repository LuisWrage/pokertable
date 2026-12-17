/**
 * WebKit check with WebKitGTK (MiniBrowser driven over WebDriver). This is the WebKit engine on Linux, not
 * Safari on an iPhone: no touch input, no safe-area insets, no iOS toolbar. It answers "does the layout, the
 * table and a played hand work in WebKit", nothing more.
 * Needs: the built app on the local worker (`npm run build && npx wrangler dev --port 8787`, bots only, nothing
 * live) and the driver (`xvfb-run -a -s "-screen 0 1920x1200x24" WebKitWebDriver --port=4444`).
 *   node scripts/qa/webkit.mjs [tag]
 */
import path from 'node:path';
import { openSession } from './webdriver.mjs';
import { OUT } from './harness.mjs';

const APP = process.env.QA_APP ?? 'http://localhost:8787';
const tag = process.argv[2] ?? 'webkit';
const fails = [];
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };
const file = (name) => path.join(OUT, tag, `${name}.png`);

/** Runs in the page: what is cut, covered, broken or unreachable right now. */
const AUDIT = (opts) => {
  const out = [];
  const vw = innerWidth; const vh = innerHeight;
  const shown = (el) => { const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false; for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) return false; } return true; };
  const q = (s) => [...document.querySelectorAll(s)].filter(shown);
  const R = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
  if (document.documentElement.scrollWidth > vw + 1) out.push(`page scrolls sideways (${document.documentElement.scrollWidth} > ${vw})`);
  const seats = q('[data-qa="seat"] .kyoto-seat-body').map(R);
  if (opts.table && seats.length < 2) out.push(`only ${seats.length} seats drawn`);
  for (const s of seats) if (s.x < -1 || s.y < -1 || s.x + s.w > vw + 1 || s.y + s.h > vh + 1) out.push(`seat cut by the window ${JSON.stringify(s)}`);
  for (let i = 0; i < seats.length; i++) for (let j = i + 1; j < seats.length; j++) {
    const a = seats[i]; const b = seats[j];
    if (Math.hypot(a.x + a.w / 2 - b.x - b.w / 2, a.y + a.h / 2 - b.y - b.h / 2) < (a.w + b.w) / 2 - 1) out.push('two seats overlap');
  }
  const broken = q('img').filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.getAttribute('src'));
  if (broken.length) out.push(`images not drawn: ${[...new Set(broken)].slice(0, 4).join(', ')}`);
  const hit = (el) => { const r = el.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!t && (t === el || el.contains(t) || t.contains(el)); };
  const actions = q('[data-action]');
  for (const b of actions) {
    const r = R(b);
    if (!hit(b)) out.push(`action "${b.textContent.trim()}" is covered`);
    if (r.x < -1 || r.x + r.w > vw + 1 || r.y + r.h > vh + 1) out.push(`action "${b.textContent.trim()}" cut by the window`);
    for (const s of seats) if (r.x < s.x + s.w && s.x < r.x + r.w && r.y < s.y + s.h && s.y < r.y + r.h) out.push(`action "${b.textContent.trim()}" lies on a seat`);
  }
  const wings = q('[data-qa="sticker-tray"]').map(R);
  for (const w of wings) {
    if (w.x < -1 || w.x + w.w > vw + 1) out.push('sticker wing cut by the window');
    for (const s of seats) {
      const cx = s.x + s.w / 2; const cy = s.y + s.h / 2;
      const nx = Math.min(Math.max(cx, w.x), w.x + w.w); const ny = Math.min(Math.max(cy, w.y), w.y + w.h);
      if (Math.hypot(cx - nx, cy - ny) < s.w / 2 + 6) out.push('sticker wing closer than 6px to a stool');
    }
  }
  for (const b of q('[data-qa="sticker-tray"] button')) if (!hit(b)) out.push('a sticker is covered');
  return {
    out, seats: seats.length, actions: actions.map((b) => b.textContent.trim()), wings: wings.length,
    cards: q('[data-qa="hero-cards"] img[alt]').map((i) => i.alt).filter(Boolean),
    layout: document.querySelector('[data-qa="portrait-table"]') ? 'portrait' : document.querySelector('[data-layout]')?.getAttribute('data-layout') ?? 'desktop tree',
    size: `${vw}x${vh}`, errors: window.__errs ?? [],
  };
};
const HOOK = () => { if (!window.__errs) { window.__errs = []; addEventListener('error', (e) => window.__errs.push(String(e.message))); addEventListener('unhandledrejection', (e) => window.__errs.push(String(e.reason))); } return true; };

const b = await openSession();
try {
  const info = await b.js(() => ({ ua: navigator.userAgent, dpr: devicePixelRatio }));
  console.log(`WebKitGTK ${b.version} (${info.ua})`);
  const feats = await b.js(() => Object.fromEntries([['width', '1cqw'], ['container-type', 'size'], ['translate', '1px 2px'], ['height', '100dvh'], ['aspect-ratio', '1 / 1'], ['color', 'color-mix(in srgb, red 40%, blue)'], ['backdrop-filter', 'blur(2px)'], ['-webkit-backdrop-filter', 'blur(2px)'], ['inset', '0'], ['gap', '4px'], ['touch-action', 'pan-y'], ['overscroll-behavior', 'contain'], ['mask-image', 'linear-gradient(#000, transparent)'], ['-webkit-mask-image', 'linear-gradient(#000, transparent)'], ['padding', 'env(safe-area-inset-bottom)'], ['offset-path', 'path("M0 0 L 10 10")']].map(([p, v]) => [`${p}: ${v}`, CSS.supports(p, v)])));
  for (const [k, v] of Object.entries(feats)) {
    const optional = k.startsWith('backdrop-filter') || k.startsWith('mask-image') || k.startsWith('-webkit-') || k.startsWith('offset-path');
    if (optional) console.log(`     CSS ${k}: ${v}`); else check(v, `CSS ${k}`);
  }
  check(feats['backdrop-filter: blur(2px)'] || feats['-webkit-backdrop-filter: blur(2px)'], 'CSS backdrop-filter (plain or -webkit-)');
  check(feats['mask-image: linear-gradient(#000, transparent)'] || feats['-webkit-mask-image: linear-gradient(#000, transparent)'], 'CSS mask-image (plain or -webkit-)');

  // 1. Lobby, upright window.
  await b.resize(393, 852);
  await b.goto(`${APP}/`);
  await b.wait(() => !!document.querySelector('[data-qa="casual-lobby"]'), 15000);
  await b.js(HOOK);
  await b.sleep(1500);
  let a = await b.js(AUDIT, {});
  await b.shot(file('1-lobby-upright'));
  check(a.out.length === 0, `lobby ${a.size}: nothing cut or broken ${a.out.join(' | ')}`);

  // 2. Open a bot table and sit down (local worker, bots only).
  await b.js(() => { document.querySelector('[data-qa="casual-private"]').click(); return true; });
  await b.wait(() => !!document.getElementById('lobby-bots'), 5000);
  await b.js(() => { const el = document.getElementById('lobby-bots'); if (el && el.getAttribute('aria-checked') !== 'true') el.click(); return true; });
  await b.sleep(300);
  check(await b.clickText('button', 'Tisch eröffnen'), 'lobby: "Tisch eröffnen" pressed');
  await b.wait(() => !!document.querySelector('[data-qa="casual-enter"]'), 10000);
  check(await b.clickText('[data-qa="casual-enter"], button', 'Tisch betreten'), 'lobby: "Tisch betreten" pressed');
  check(!!(await b.wait(() => !!document.querySelector('[data-qa="portrait-table"]'), 15000)), 'upright window shows the portrait table');
  await b.js(HOOK);
  await b.sleep(1200);
  a = await b.js(AUDIT, { table: true });
  await b.shot(file('2-table-spectator'));
  check(a.out.length === 0, `spectator ${a.size}: nothing cut or covered (${a.seats} seats) ${a.out.join(' | ')}`);
  check(await b.clickText('[data-qa="quick-seat"]', ''), 'quick seat pressed');
  const nameField = await b.wait(() => !!document.querySelector('.hud-modal input.hud-field'), 6000);
  if (nameField) {
    const [input] = await b.find('.hud-modal input.hud-field');
    await b.click(input);
    for (const ch of 'Webkit') { await b.type(input, ch); await b.sleep(40); }
    await b.sleep(300);
    if (!(await b.js(() => (document.querySelector('.hud-modal input.hud-field')?.value ?? '').length > 0))) {
      // Driver keys did not arrive: set the value the way React reads it.
      await b.js(() => { const el = document.querySelector('.hud-modal input.hud-field'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 'Webkit'); el.dispatchEvent(new Event('input', { bubbles: true })); return true; });
      await b.sleep(300);
    }
    await b.shot(file('3-join-dialog'));
    check(await b.clickText('button', 'Platz nehmen'), 'join dialog: "Platz nehmen" pressed');
  }
  check(!!(await b.wait(() => document.querySelectorAll('[data-qa="hero-cards"] img[alt]').length >= 2, 45000)), 'seated: own hole cards are dealt');
  await b.sleep(1500);
  a = await b.js(AUDIT, { table: true });
  await b.shot(file('4-seated'));
  check(a.out.length === 0, `seated ${a.size}: nothing cut or covered ${a.out.join(' | ')}`);
  check(a.cards.length === 2, `seated: two own cards readable (${a.cards})`);

  // 4. Own turn, upright.
  const myTurn = () => document.querySelectorAll('[data-action="fold"], [data-action="check"], [data-action="call"]').length > 0 && !document.querySelector('.m-dock--pre');
  check(!!(await b.wait(myTurn, 90000)), 'own turn reached (bots act first)');
  await b.sleep(500);
  a = await b.js(AUDIT, { table: true });
  await b.shot(file('6-own-turn-upright'));
  check(a.actions.length >= 2, `own turn: actions offered (${a.actions.join(', ')})`);
  check(a.out.length === 0, `own turn ${a.size}: every action reachable, nothing covered ${a.out.join(' | ')}`);
  const cardsBefore = a.cards.join(' ');

  // 5. Rotate with the turn open: same hand, actions still reachable.
  await b.resize(852, 393);
  await b.sleep(1500);
  a = await b.js(AUDIT, { table: true });
  await b.shot(file('7-own-turn-rotated'));
  check(a.layout !== 'portrait', `rotated ${a.size}: the low window leaves the portrait table`);
  check(a.out.length === 0, `rotated ${a.size}: nothing cut or covered ${a.out.join(' | ')}`);
  const cardsAfter = await b.js(() => [...new Set([...document.querySelectorAll('img.kyoto-card[alt]')].map((i) => i.alt).filter(Boolean))].join(' '));
  check(cardsBefore.split(' ').every((c) => cardsAfter.includes(c)), `rotated: the same own cards (${cardsBefore} / ${cardsAfter})`);
  if (a.actions.length) {
    check(await b.clickText('[data-action="check"], [data-action="call"]', '') || await b.clickText('[data-action="fold"]', ''), 'rotated: an action can be pressed');
  } else console.log('     rotated: the turn timer ran out during the rotation, no action left to press');
  await b.sleep(2500);
  a = await b.js(AUDIT, { table: true });
  await b.shot(file('8-after-action-rotated'));
  check(a.out.length === 0, `after the action ${a.size}: nothing cut or covered ${a.out.join(' | ')}`);

  // 6. Back upright and on to a wide window.
  await b.resize(393, 852);
  await b.sleep(1500);
  a = await b.js(AUDIT, { table: true });
  await b.shot(file('9-back-upright'));
  check(a.layout === 'portrait' && a.out.length === 0, `back upright ${a.size}: portrait table, nothing cut ${a.out.join(' | ')}`);
  // Sticker wings (they close by design when the own turn starts, so act first if it is our turn).
  let wingsOk = false;
  for (let tries = 0; tries < 4 && !wingsOk; tries++) {
    if (await b.js(() => document.querySelectorAll('[data-action="fold"]').length > 0)) { await b.clickText('[data-action="check"], [data-action="fold"]', ''); await b.sleep(500); }
    await b.clickText('[data-qa="sticker-trigger"]', '');
    await b.sleep(450);
    a = await b.js(AUDIT, { table: true });
    wingsOk = a.wings === 2;
    if (wingsOk) {
      await b.shot(file('9b-sticker-wings'));
      check(a.out.length === 0, `sticker wings ${a.size}: free of stools, window and each other ${a.out.join(' | ')}`);
    } else await b.sleep(1500);
  }
  check(wingsOk, 'sticker wings open beside the own cards');
  await b.js(() => { document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return true; });
  await b.sleep(300);
  await b.resize(1366, 768);
  await b.sleep(1800);
  a = await b.js(AUDIT, { table: true });
  await b.shot(file('10-desktop'));
  check(a.out.length === 0, `desktop ${a.size}: nothing cut or covered ${a.out.join(' | ')}`);
  check(a.errors.length === 0, `no script errors in WebKit ${a.errors.slice(0, 3).join(' | ')}`);
} catch (e) {
  check(false, `run aborted: ${e.message}`);
} finally {
  await b.close().catch(() => {});
}
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall WebKit checks passed');
process.exit(fails.length ? 1 : 0);
