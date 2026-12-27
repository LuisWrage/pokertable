/**
 * The picture a chat shows for a link to the club: the table of the start page, and on its cloth the sign, the name and
 * the first sentence of the page's own description. Taken from the running site (npm run dev, or QA_BASE):
 *   node scripts/build-share-picture.mjs
 * Writes public/og-share.jpg. The middle holds everything that matters: some chats cut the picture to a square.
 */
import sharp from 'sharp';
import { BASE, launch, openPage, settle } from './qa/harness.mjs';
import { noServer } from './qa/scenes/kit.mjs';

const OUT = 'public/og-share.jpg';
const SIZE = { width: 1200, height: 630 };
/** Taken twice as large and then made smaller: edges and letters come out fine. */
const SHARPER = 2;

/** Only the room of the start page stays; the table fills it with all its places. */
const LAYOUT = `
  .lc-lobby > :not(.lc-stage) { visibility: hidden; }
  .lc-stage .lc-table { left: 50%; top: 50.4%; width: 872px; }
  .lc-table .lc-signet { display: grid; justify-items: center; gap: 1.2cqw; top: 30.5%; }
  .share-name { display: flex; align-items: center; gap: 1.6cqw; font-family: var(--font-display); font-size: 7.9cqw; font-weight: var(--weight-display); letter-spacing: var(--tracking-display); }
  .share-name img { height: 1em; }
  .share-line { font-size: 3cqw; font-weight: var(--weight-strong); }
`;

const browser = await launch();
const page = await openPage(browser, { w: SIZE.width, h: SIZE.height, dpr: SHARPER, reducedMotion: 'reduce' });
await noServer(page);
await page.goto(BASE);
await page.waitForSelector('.lc-signet');
await page.addStyleTag({ content: LAYOUT });
await page.evaluate(() => {
  const content = (name) => document.querySelector(`meta[property="${name}"]`).content;
  const name = document.createElement('span');
  name.className = 'share-name';
  name.append(Object.assign(new Image(), { src: '/assets/raster/club-emblem.webp', alt: '' }), content('og:title'));
  const line = document.createElement('span');
  line.className = 'share-line';
  line.textContent = content('og:description').split('. ')[0];
  document.querySelector('.lc-signet').replaceChildren(name, line);
  // The lobby writes the place of its table onto the table itself: here the table has the whole picture.
  document.querySelector('.lc-table').removeAttribute('style');
});
await settle(page, 1200);
const taken = await page.screenshot();
await browser.close();

const { size } = await sharp(taken).resize(SIZE.width, SIZE.height).jpeg({ quality: 86, mozjpeg: true, chromaSubsampling: '4:4:4' }).toFile(OUT);
console.log(`${OUT}: ${SIZE.width} x ${SIZE.height}, ${Math.round(size / 1024)} KB`);
