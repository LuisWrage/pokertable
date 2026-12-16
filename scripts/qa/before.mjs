import { launch, heroTurnScene, shot } from './harness.mjs';
const sizes = (process.argv[2] ?? '393x852,852x393,1366x768').split(',').map((s) => s.split('x').map(Number));
const seats = Number(process.argv[3] ?? 6);
const tag = process.argv[4] ?? 'before';
const browser = await launch();
for (const [w, h] of sizes) {
  const { page, room } = await heroTurnScene(browser, { w, h, seats, dpr: w > 1000 ? 1 : 2 });
  console.log(w, h, await shot(page, `${tag}/${seats}max-${w}x${h}`), page.errors.slice(0, 3), 'pot', room.state().potTotal);
  await page.context().close();
}
await browser.close();
process.exit(0);
