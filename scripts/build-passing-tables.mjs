/**
 * The tables the camera passes on the ride to the next table (src/room/tableRide.ts): the real six-seat table in the
 * middle of a hand, without floor and controls, smeared sideways the way a moving camera sees it.
 *   npm run dev:web, then: node scripts/build-passing-tables.mjs
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { BASE, MockRoom, defaultPolicy, launch, openPage, settle } from './qa/harness.mjs';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets', 'raster');
/** Way of the camera while the shutter is open, as a share of the picture's width. */
const SMEAR = 0.026;
const PICTURES = [
  { file: 'passing-table.webp', w: 1440, h: 900, dpr: 1, part: '.kyoto-stage' },
  { file: 'passing-table-portrait.webp', w: 393, h: 852, dpr: 2, part: '.m-table-zone' },
];
/** Only the things on the table; what belongs to one player's view or to the moment stays out. */
const BARE = `
  html, body, .hud-room, .m-room, .kyoto-viewport.kyoto-viewport--live { background: transparent !important; }
  .m-floor, .m-room::before, .kyoto-viewport--live::before, .kyoto-viewport--live::after, .kyoto-z-floor-light, .kyoto-edge-glow,
  .kyoto-z-callout, .kyoto-z-hand, .kyoto-turn-svg, .kyoto-bet-amount, .kyoto-z-pot-amount, .kyoto-hero-bar,
  .hud-room > :not(.kyoto-viewport), .m-room > :not(.m-table-zone) { visibility: hidden !important; }
  .hud-room > :not(.kyoto-viewport) *, .m-room > :not(.m-table-zone) * { visibility: hidden !important; }`;

/** Mean of every pixel with its neighbours left and right. */
function smear(picture, reach) {
  const width = 2 * Math.round(reach / 2) + 1;
  const kernel = Array.from({ length: 3 * width }, (_, i) => (i >= width && i < 2 * width ? 1 : 0));
  return sharp(picture).convolve({ width, height: 3, kernel }).png().toBuffer();
}

const browser = await launch();
for (const { file, w, h, dpr, part } of PICTURES) {
  const room = await new MockRoom({ seats: 6 }).init();
  const page = await openPage(browser, { w, h, dpr });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.locator('.kyoto-stage').first().waitFor();
  await room.fill(-1, 6);
  await room.start();
  while (room.state().street === 'preflop') {
    const state = room.state();
    await room.npcAct(state.activeSeatIndex, ...defaultPolicy(state, state.seats[state.activeSeatIndex]));
  }
  await settle(page, 3500);
  await page.addStyleTag({ content: BARE });
  const sharpPicture = await page.locator(part).first().screenshot({ omitBackground: true });
  const smeared = await smear(sharpPicture, w * dpr * SMEAR);
  const { size } = await sharp(await smear(smeared, w * dpr * SMEAR * 0.5)).webp({ quality: 72, alphaQuality: 80 }).toFile(path.join(OUT, file));
  console.log(`${file} ${Math.round(size / 1024)} KB`);
  await page.context().close();
  room.table.dispose();
}
await browser.close();
