/**
 * The status line stands in the middle of the screen, however wide the corners beside it are, and names who acts and who
 * wins, never the hand: the own turn and the own win large in Hepta, everything else quiet. Where a corner needs the
 * room, the line gives way only as far as it has to.
 *   node scripts/qa/status-line.mjs [WxH …]
 */
import { heroTurnScene, launch, raiseThenFold, settle, shot } from './harness.mjs';

const sizes = process.argv.slice(2).length ? process.argv.slice(2) : ['360x740', '393x852', '768x1024', '852x393', '1024x768', '1280x720', '1440x900'];
/** The largest distance from the middle that still counts as standing in it. */
const NEAR = 1.5;
/** What the line may be pushed to: this close to the corner that needs the room. */
const TOUCHING = 12;
/** The large line steps down to this beside the invite button of a phone; the quiet one is never larger. */
const LARGE = 16;
const QUIET = 15;
const failed = [];
const check = (ok, text) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`);
  if (!ok) failed.push(text);
};

const look = (page) => page.evaluate(() => {
  const el = document.querySelector('.kyoto-turn-text');
  const range = document.createRange();
  range.selectNodeContents(el);
  const words = range.getBoundingClientRect();
  // The line itself: wider than its words where a part of them found no room and dropped out.
  const r = el.getBoundingClientRect();
  const corners = [...document.querySelectorAll('[data-qa="bb-toggle"], [data-opens-invite], .m-hud-right button, .kyoto-hud-tr button')]
    .map((c) => c.getBoundingClientRect()).filter((c) => c.width > 0 && c.top < r.bottom && c.bottom > r.top);
  const middle = words.left + words.width / 2;
  return {
    text: el.textContent, size: parseFloat(getComputedStyle(el).fontSize), hepta: getComputedStyle(el).fontFamily.includes('Hepta'),
    off: middle - innerWidth / 2,
    left: Math.min(...corners.filter((c) => c.right <= middle).map((c) => r.left - c.right), Infinity),
    right: Math.min(...corners.filter((c) => c.left >= middle).map((c) => c.left - r.right), Infinity),
  };
});

const browser = await launch();
async function judge(page, id, what, { text, large }) {
  const seen = await look(page);
  const pushed = seen.off > 0 ? seen.left <= TOUCHING : seen.right <= TOUCHING;
  const free = Math.min(seen.left, seen.right) >= 0;
  check(free && (Math.abs(seen.off) <= NEAR || pushed), `${id} ${what}: "${seen.text}" stands ${seen.off.toFixed(1)} px beside the middle, ${Math.round(seen.left)} px free on the left, ${Math.round(seen.right)} on the right`);
  check(text.test(seen.text), `${id} ${what}: names who, not the hand ("${seen.text}")`);
  if (large !== undefined) check(large ? seen.hepta && seen.size >= LARGE : !seen.hepta && seen.size <= QUIET, `${id} ${what}: ${large ? 'large in Hepta' : 'quiet'}, ${seen.size.toFixed(1)} px`);
}

for (const size of sizes) {
  const [w, h] = size.split('x').map(Number);
  for (const [blinds, config] of [['5/10', {}], ['5.000/10.000', { sb: 5000, bb: 10000, stack: 1000000 }]]) {
    const { room, page } = await heroTurnScene(browser, { w, h, room: { ...config, timings: { showdownHoldMs: 60000, showWindowMs: 60000 } }, policy: raiseThenFold(config.bb ? 25000 : 25) });
    const id = `${size} ${blinds}`;
    await judge(page, id, 'own turn', { text: /^Du bist am Zug$/, large: blinds === '5/10' || undefined });
    const st = room.state();
    await room.table.handleMessage(room.pageConnId, { type: 'game:action', handId: st.handId, actionSeq: st.actionSeq, action: 'raise', amount: st.config.bigBlind * 9 });
    await settle(page, 500);
    await judge(page, id, 'turn of another', { text: /^\S+ ist am Zug$/, large: false });
    for (let step = 0; step < 20 && room.state().activeSeatIndex !== null; step++) await room.runTo(null, () => ['fold']);
    await page.waitForSelector('[data-qa="winner-line"]', { timeout: 20000 });
    await settle(page, 500);
    await judge(page, id, 'own win', { text: /^Du gewinnst$/, large: blinds === '5/10' || undefined });
    await shot(page, `status-line/${size}-${blinds.length}`);
    await page.context().close();
  }
}
await browser.close();
console.log(failed.length ? `FAILED ${failed.length}` : 'all checks passed');
process.exit(failed.length ? 1 : 0);
