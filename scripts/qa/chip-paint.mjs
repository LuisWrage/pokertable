/**
 * Chips are never black (luis, 2026-12-21: "flackern die Chips manchmal noch schwarz"). On an iPhone a pile that
 * starts to move is a new set of pictures, and a chip whose picture is not painted yet showed only its ground shadow.
 * The worst case is staged here: the chip sprites never arrive. On a stepped clock every third frame of a raise, a
 * sweep and a won pot is photographed, and the middle of every flying chip must still be clay and not a hole.
 *   node scripts/qa/chip-paint.mjs [WxH:seats,...]
 */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { launch, openPage, MockRoom, BASE, OUT, defaultPolicy } from './harness.mjs';

const runs = (process.argv[2] ?? '393x852:6,360x740:9').split(',').map((s) => s.split(/[x:]/).map(Number));
const CHIPS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'assets', 'chips');
const DENOMS = [1, 5, 25, 100, 500, 1000];
/** Brightness (0..255) below which the middle of a chip counts as black: the darkest clay, 100, has 69, the bare shadow 23. */
const BLACK = 34;
const fails = [];

async function run(browser, w, h, seats) {
  const id = `${w}x${h} ${seats}-max`;
  const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${id} ${msg}`); if (!ok) fails.push(`${id} ${msg}`); };
  const room = await new MockRoom({ seats, frozen: false, timings: { showdownHoldMs: 60000 } }).init();
  const page = await openPage(browser, { w, h, dpr: 1, floppy: 'off' }); // he moves with the engine that is taken away below
  await page.addInitScript(() => { delete Element.prototype.animate; });
  const asked = new Set();
  await page.route('**/assets/chips/*', (route) => { asked.add(new URL(route.request().url()).pathname.split('/').pop()); });
  await page.clock.install({ time: Date.now() });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`, { waitUntil: 'commit' });
  await page.waitForFunction(() => !!document.querySelector('[data-qa="portrait-table"]'), null, { timeout: 15000 });
  await page.waitForTimeout(300);
  const missing = [...DENOMS.map((d) => `clay-${d}.webp`), ...fs.readdirSync(CHIPS).filter((f) => f.startsWith('skin-'))].filter((f) => !asked.has(f));
  check(missing.length === 0, `every chip picture is fetched before the first hand (${missing.join(', ') || 'all'})`);
  await room.fill(0);
  await room.seatHero(0);
  await room.start();
  await room.runTo(0, (st) => (st.currentHighBet <= 10 ? ['raise', 25] : ['call']));
  await page.waitForTimeout(2200);
  await page.clock.pauseAt(Date.now() + 3000);
  await page.clock.runFor(400);

  const film = async (frames, tag) => {
    await new Promise((r) => setTimeout(r, 80));
    let seen = 0;
    let darkest = 255;
    const black = [];
    let heavy = 0;
    for (let i = 0; i < frames; i++) {
      await page.clock.runFor(16);
      if (i % 3) continue;
      const pts = await page.evaluate(() => {
        const cover = [...document.querySelectorAll('[data-qa="board-card"], .m-opp-card, .m-hero-card, [data-qa="seat"] .kyoto-seat-body, .kyoto-bet-amount')].map((e) => e.getBoundingClientRect());
        const flights = [...document.querySelectorAll('.kyoto-flight')].filter((f) => Number(getComputedStyle(f).opacity) > 0.99);
        const plain = flights.every((f) => [...f.querySelectorAll('*')].every((e) => { const s = getComputedStyle(e); return s.filter === 'none' && s.mixBlendMode === 'normal'; }));
        const at = flights.flatMap((f) => [...f.querySelectorAll('.kyoto-chip-col')].map((c) => c.querySelector('.kyoto-chip-disc:last-of-type')).filter(Boolean).map((d) => {
          const r = d.getBoundingClientRect();
          return { x: r.left + r.width * 0.46, y: r.top + r.height * 0.46 };
        })).filter((p) => p.x > 4 && p.y > 4 && p.x < innerWidth - 4 && p.y < innerHeight - 4 && !cover.some((b) => p.x > b.left - 3 && p.x < b.right + 3 && p.y > b.top - 3 && p.y < b.bottom + 3));
        return { at, plain };
      });
      if (!pts.plain) heavy++;
      if (!pts.at.length) continue;
      const png = await page.screenshot();
      const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      for (const p of pts.at) {
        // Mean brightness of the 5x5 pixels in the middle of the chip.
        let sum = 0;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
          const o = ((Math.round(p.y) + dy) * info.width + Math.round(p.x) + dx) * info.channels;
          sum += (data[o] + data[o + 1] + data[o + 2]) / 3;
        }
        const light = Math.round(sum / 25);
        darkest = Math.min(darkest, light);
        seen++;
        if (light < BLACK) {
          if (black.length === 0) { const dir = path.join(OUT, 'chip-paint'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, `${w}x${h}-${seats}-${tag}.png`), png); }
          black.push(i);
        }
      }
    }
    check(seen > 0 && black.length === 0, `${tag}: every flying chip shows its clay (${black.length} of ${seen} black, darkest ${darkest})`);
    check(heavy === 0, `${tag}: no filter and no blend mode on a moving pile`);
  };

  const raise = async () => {
    await page.locator('[data-action="open-raise"]').tap();
    await page.clock.runFor(700);
    await page.locator('.m-btn--raise').tap();
  };
  await raise();
  await film(36, 'raise');
  await page.clock.runFor(600);
  await room.runTo(0, defaultPolicy);
  await film(90, 'sweep');
  await page.clock.runFor(1500);
  await raise();
  await new Promise((r) => setTimeout(r, 80));
  await page.clock.runFor(900);
  await room.runTo(0, () => ['fold']);
  await film(90, 'win');
  check(page.errors.length === 0, `no page errors ${page.errors.slice(0, 2).join(' | ')}`);
  await page.context().close();
}

const browser = await launch();
await Promise.all(runs.map((r) => run(browser, ...r).catch((e) => { fails.push(`${r.join(' ')} ${e.message}`); console.log(`FAIL ${r.join(' ')} ${e.message}`); })));
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED\n${fails.join('\n')}` : '\nall ok');
process.exit(fails.length ? 1 : 0);
