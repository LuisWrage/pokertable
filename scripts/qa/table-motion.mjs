/**
 * What moves on the table over whole hands: deal, bets, sweep into the pot, showdown, pot to the winner, next dealer.
 * Only transform, opacity and colour change, so no frame lays the table out anew. With less motion nothing glides:
 * a thing is at its new place at once and fades in there.
 *   node scripts/qa/table-motion.mjs [WxH,…] [hands]
 */
import { defaultPolicy, launch, openPage } from './harness.mjs';
import { table } from './scenes/kit.mjs';

const [sizes = '393x852,852x393,1440x900', hands = '1'] = process.argv.slice(2);
const CHEAP = new Set(['transform', 'translate', 'scale', 'rotate', 'opacity', 'visibility', 'z-index', 'color', 'fill', 'stroke', 'background-color', 'border-color']);
/** What has a way over the cloth. */
const MOVING = '[data-qa="dealer-puck"], .kyoto-flight, .kyoto-chip-col, .m-opp-cards, .m-opp-card, .m-hero-throw, .m-hero-card, .pt-cards, .pt-hc, .kyoto-throw-card, [data-qa="board-card"], .kyoto-seat-body, .m-hand, .kyoto-slot-hand';
/** So many frames on the way, one after the other, are a glide; fewer are a jump. */
const GLIDE_FRAMES = 4;
const failed = [];
const check = (ok, text) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`);
  if (!ok) failed.push(text);
};

/** Page side: every property that is animated on the table, and the longest unbroken way of everything that moves. */
const WATCH = ({ moving, glideFrames }) => {
  const kebab = (s) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`).replace('css-', '');
  const nameOf = (el, pseudo) => `.${[...el.classList].slice(0, 2).join('.')}${pseudo ?? ''}`;
  const animated = new Map(); // property -> who
  const glides = new Map(); // who -> frames on the way
  const inline = new Map(); // element -> { property: [last value, changes in a row] }
  const last = new Map();
  const look = () => {
    const stage = document.querySelector('.kyoto-stage');
    if (stage) {
      for (const a of document.getAnimations()) {
        const el = a.effect?.target;
        if (!el || !stage.contains(el)) continue;
        for (const k of a.effect.getKeyframes()) for (const p of Object.keys(k)) if (!['offset', 'computedOffset', 'easing', 'composite'].includes(p)) animated.set(kebab(p), nameOf(el, a.effect.pseudoElement));
      }
      // framer-motion writes what it moves into the style of the element, frame by frame
      for (const el of stage.querySelectorAll('[style]')) {
        const seen = inline.get(el) ?? inline.set(el, {}).get(el);
        for (const p of ['left', 'top', 'right', 'bottom', 'width', 'height', 'box-shadow', 'filter', 'margin-left', 'margin-top']) {
          const v = el.style.getPropertyValue(p);
          const was = seen[p];
          seen[p] = [v, was && was[0] !== v ? was[1] + 1 : 0];
          if (seen[p][1] >= glideFrames) animated.set(p, nameOf(el));
        }
      }
      for (const el of stage.querySelectorAll(moving)) {
        const r = el.getBoundingClientRect();
        let opacity = 1;
        for (let up = el; up !== stage; up = up.parentElement) opacity *= Number(getComputedStyle(up).opacity);
        const at = [r.x + r.width / 2, r.y + r.height / 2, r.width];
        const was = last.get(el);
        const moved = was && opacity > 0.02 && at.some((v, i) => Math.abs(v - was.at[i]) > 0.7);
        const run = moved ? was.run + 1 : 0;
        last.set(el, { at, run });
        if (run > (glides.get(nameOf(el)) ?? 0)) glides.set(nameOf(el), run);
      }
    }
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
  window.__motion = () => ({ animated: [...animated], glides: [...glides].filter(([, n]) => n >= glideFrames) });
};

const browser = await launch();
for (const size of sizes.split(',')) for (const calm of [false, true]) {
  const [w, h] = size.split('x').map(Number);
  const id = `${size}${calm ? ' less motion' : ''}`;
  const page = await openPage(browser, { w, h, reducedMotion: calm ? 'reduce' : 'no-preference', floppy: 'off' });
  const { room } = await table({ open: async () => page }, { seats: 6, room: { frozen: false }, policy: null });
  await page.waitForTimeout(1200);
  await page.evaluate(WATCH, { moving: MOVING, glideFrames: GLIDE_FRAMES });
  for (let n = 0; n < Number(hands); n++) {
    const hand = room.state().handId;
    const seen = new Set();
    // a bet on every street, two callers, so chips, pot and shown hands all have a way to go
    let beats = 0;
    const over = () => room.state().street === 'showdown' || room.state().handId !== hand;
    while (!over() && beats++ < 60) {
      const seq = room.state().actionSeq;
      await room.play((st, seat) => (st.street !== 'preflop' && !st.currentHighBet ? ['bet', 40] : defaultPolicy(st, seat)), (st) => st.actionSeq !== seq);
      // the sweep and the new cards of a street take longer than a call
      await page.waitForTimeout(seen.has(room.state().street) ? 200 : 900);
      seen.add(room.state().street);
    }
    for (const end = Date.now() + 12_000; room.state().handId === hand && Date.now() < end; ) await page.waitForTimeout(100);
    check(room.state().handId !== hand, `${id} the next hand is dealt`);
    await page.waitForTimeout(1500);
  }
  const { animated, glides } = await page.evaluate(() => window.__motion());
  const dear = animated.filter(([p]) => !CHEAP.has(p));
  check(animated.length > 0 || calm, `${id} something moves (${animated.map(([p]) => p).join(', ')})`);
  check(dear.length === 0, `${id} only transform, opacity and colour change (${dear.map((d) => d.join(' of ')).join(', ') || 'nothing else'})`);
  if (calm) check(glides.length === 0, `${id} nothing glides (${glides.map(([who, n]) => `${who} ${n} frames`).join(', ') || 'all at their places at once'})`);
  else check(glides.length > 0, `${id} on their way: ${glides.map(([who, n]) => `${who} ${n}`).join(', ')}`);
  await page.context().close();
}
await browser.close();
console.log(failed.length ? `FAILED ${failed.length}` : 'all checks passed');
process.exit(failed.length ? 1 : 0);
