/**
 * The turn ring runs exactly around the stool (luis, 2026-12-24: "da ist so eine kleine Lücke, weil der irgendwie
 * nicht ganz mittig ist"). Every stool of the table is put on the clock, painted once alone and once with the ring
 * alone, and the two middles are compared on the finished pixels. Then both together, with the ring at its narrowest
 * and at its widest breath: no dark pixel may lie between rim and ring.
 *   node scripts/qa/turn-ring.mjs [WxH@DPR,...] [seats]
 */
import sharp from 'sharp';
import { launch, openPage, MockRoom, BASE, settle } from './harness.mjs';

const runs = (process.argv[2] ?? '360x740@3,393x852@3,402x874@2,844x390@3,1366x768@1,1440x900@2').split(',').map((s) => s.split(/[x@]/).map(Number));
const seats = Number(process.argv[3] ?? 9);
/** Largest distance between the two middles, in pixels of the screen. */
const LIMIT = 0.6;
/** Rim and ring together (255 = nothing of the dark shows through) where they meet. */
const LIT = 230;
const fails = [];

/** Middle and radius of what is painted in one colour channel, weighted by its strength (finer than a pixel). */
async function disc(png, channel) {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let sum = 0; let sx = 0; let sy = 0;
  for (let i = 0; i < info.width * info.height; i++) {
    const v = data[i * info.channels + channel];
    sum += v; sx += v * ((i % info.width) + 0.5); sy += v * (Math.floor(i / info.width) + 0.5);
  }
  return { x: sx / sum, y: sy / sum, area: sum / 255 };
}

/** The darkest spot on the way from the rim out into the ring, all the way around. */
async function darkest(png, middle, unit) {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let low = 255;
  for (let a = 0; a < 360; a += 3) {
    for (let r = 47 * unit; r < 51.5 * unit; r += 0.5) {
      const x = Math.floor(middle.x + r * Math.cos((a * Math.PI) / 180));
      const y = Math.floor(middle.y + r * Math.sin((a * Math.PI) / 180));
      const i = (y * info.width + x) * info.channels;
      low = Math.min(low, data[i] + data[i + 1]);
    }
  }
  return low;
}

const browser = await launch();
for (const [w, h, dpr = 1] of runs) {
  const room = await new MockRoom({ seats }).init();
  const page = await openPage(browser, { w, h, dpr, floppy: 'off' });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForSelector('.kyoto-stage:not([data-bare])', { timeout: 15000 });
  await room.fill(0);
  await room.seatHero(0);
  await room.start();
  await settle(page, 1700);
  const boxes = await page.evaluate(async () => {
    const img = new Image();
    img.src = document.querySelector('.kyoto-stool-img image').href.baseVal;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = '#0f0';
    g.fillRect(0, 0, c.width, c.height);
    const green = c.toDataURL();
    document.head.insertAdjacentHTML('beforeend', `<style>
      html, body { background: #000 !important; }
      body * { visibility: hidden !important; }
      .kyoto-stool-img, .kyoto-stool-img *, .kyoto-timer-ring, .kyoto-timer-ring * { visibility: visible !important; }
      .kyoto-timer-breath { animation: none !important; }
      .kyoto-timer-ring circle { stroke: #f0f !important; }
      .kyoto-timer-ring { filter: none !important; }
      body.only-stool .kyoto-timer-ring circle { stroke: transparent !important; }
      body.wide .kyoto-timer-breath { transform: scale(1.018); }
      body.only-ring .kyoto-stool-img image { opacity: 0; }
    </style>`);
    for (const el of document.querySelectorAll('.kyoto-stool-img')) el.firstElementChild.setAttribute('href', green);
    for (const el of document.querySelectorAll('[data-qa="seat"]')) el.classList.add('is-active');
    for (const el of document.querySelectorAll('.kyoto-timer-ring')) { el.classList.remove('is-never', 'is-off'); el.classList.add('is-on'); }
    await new Promise((r) => setTimeout(r, 900));
    return [...document.querySelectorAll('.kyoto-timer-ring')].map((el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width }; });
  });
  const part = async (name) => {
    await page.evaluate((n) => { document.body.className = n; }, name);
    await settle(page, 200);
    return page.screenshot();
  };
  const stools = await part('only-stool');
  const rings = await part('only-ring');
  const both = [await part('narrow'), await part('wide')];
  let worst = 0; let low = 255; const all = [];
  for (const b of boxes) {
    const at = { left: Math.max(0, Math.floor((b.x - 1) * dpr)), top: Math.max(0, Math.floor((b.y - 1) * dpr)) };
    const area = { ...at, width: Math.min(w * dpr - at.left, Math.ceil((b.w + 3) * dpr)), height: Math.min(h * dpr - at.top, Math.ceil((b.w + 3) * dpr)) };
    const stool = await disc(await sharp(stools).extract(area).png().toBuffer(), 1);
    const ring = await disc(await sharp(rings).extract(area).png().toBuffer(), 0);
    const off = Math.hypot(ring.x - stool.x, ring.y - stool.y);
    all.push(`${(ring.x - stool.x).toFixed(2)}/${(ring.y - stool.y).toFixed(2)}`);
    worst = Math.max(worst, off);
    for (const png of both) low = Math.min(low, await darkest(await sharp(png).extract(area).png().toBuffer(), stool, (b.w * dpr) / 116));
  }
  const ok = boxes.length === seats && worst <= LIMIT && low >= LIT;
  const line = `${w}x${h}@${dpr} ring and stool share one middle, worst ${worst.toFixed(2)} px, darkest spot between them ${low} [${all.join(' ')}]`;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${line}`);
  if (!ok) fails.push(line);
  await page.context().close();
}
await browser.close();
process.exit(fails.length ? 1 : 0);
