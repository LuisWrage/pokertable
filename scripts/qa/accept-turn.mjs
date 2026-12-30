// Hero on the clock at every acceptance size, with 6 and 9 players: closed, then with the amount field open.
// Measures visible rects (no action area on a seat / card / stack / hand strength / pot / bet / timer, status line
// clear of the top seat), hit-tests every button at its centre and near its edges, and saves screenshots.
//   node scripts/qa/accept-turn.mjs [sizes] [seats] [tag]
import fs from 'node:fs';
import path from 'node:path';
import { launch, heroTurnScene, shot, settle, atRest, measure, OUT } from './harness.mjs';

export const PHONES = ['393x852', '402x874', '430x932', '440x956', '375x667', '390x844', '360x740', '360x800', '412x915'];
export const ALL_SIZES = [
  ...PHONES,
  ...PHONES.map((s) => s.split('x').reverse().join('x')),
  '393x700', '402x724', '852x320',
  '679x390', '680x390', '681x390', '690x390', '720x390', '768x390', '812x390',
  '768x1024', '1024x768', '1280x720', '1366x768', '1440x900', '1920x1080',
];

const sizes = (process.argv[2] && process.argv[2] !== 'all' ? process.argv[2].split(',') : ALL_SIZES).map((s) => s.split('x').map(Number));
const seatCounts = (process.argv[3] ?? '6,9').split(',').map(Number);
const tag = process.argv[4] ?? 'accept';
const browser = await launch();
const rows = [];
let bad = 0;
for (const seats of seatCounts) {
  for (const [w, h] of sizes) {
    const { page } = await heroTurnScene(browser, { w, h, seats, dpr: w > 1000 ? 1 : 2 });
    // 44px targets are a touch rule; the mouse layouts (wider than 1024) keep their desktop sizes.
    const mopts = w <= 1024 && h <= 1024 ? {} : { minTarget: 0, hudTargets: false };
    const closed = await measure(page, mopts);
    await shot(page, `${tag}/${seats}max-${w}x${h}-turn`);
    let open = null;
    const opener = closed.layout === 'portrait' ? '[data-action="open-raise"]' : '[data-qa="col-more"]';
    const el = page.locator(opener).first();
    if (await el.isVisible().catch(() => false)) {
      await el.click();
      await settle(page, 450);
      await atRest(page);
      open = await measure(page, mopts);
      await shot(page, `${tag}/${seats}max-${w}x${h}-amount`);
    }
    const problems = [...closed.problems.map((p) => `closed: ${p}`), ...(open?.problems ?? []).map((p) => `amount: ${p}`), ...page.errors.map((e) => `page error: ${e}`)];
    const seat = closed.items.find((i) => i.kind === 'seat');
    rows.push({ seats, size: `${w}x${h}`, layout: closed.layout, seatPx: seat ? Math.round(seat.w) : null, amountField: open ? 'opened' : 'always visible', problems });
    bad += problems.length;
    console.log(`${seats}max ${w}x${h} ${closed.layout} seat ${seat ? Math.round(seat.w) : '-'}px ${problems.length ? `\n   - ${problems.join('\n   - ')}` : 'ok'}`);
    await page.context().close();
  }
}
fs.mkdirSync(path.join(OUT, tag), { recursive: true });
fs.writeFileSync(path.join(OUT, tag, `turn-${seatCounts.join('-')}-${sizes.length}.json`), JSON.stringify(rows, null, 1));
console.log(`${rows.length} scenes, ${bad} problems`);
await browser.close();
process.exit(bad ? 1 : 0);
