#!/usr/bin/env node
/**
 * Closed-Loop Visual Verification for Claude Code ("Give Claude Eyes")
 * Captures the Golden Blueprint AND the Live App across 3 viewports,
 * checks console errors, broken images (naturalWidth === 0), and bounding-box collisions.
 *
 * Usage:
 *   node scripts/visual-verify.mjs [http://localhost:5173]
 * Output:
 *   .claude/qa-screenshots/{blueprint-1440,live-1440,live-1280,live-mobile-844}.png
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const liveUrl = process.argv[2] || 'http://localhost:5173';
const outDir = path.resolve('.claude/qa-screenshots');
fs.mkdirSync(outDir, { recursive: true });

let playwright;
try {
  playwright = await import('playwright');
} catch {
  console.error(
    'Playwright is not installed yet. Run once: npm i -D playwright && npx playwright install chromium'
  );
  process.exit(1);
}

const browser = await playwright.chromium.launch();
const report = { liveUrl, viewports: [], errors: [], brokenImages: [], overlaps: [] };

try {
  // 1. Capture Golden Visual Reference Blueprint at 1440x900
  const bpPath = path.resolve('preview/kyoto-indigo-live-blueprint.html');
  if (fs.existsSync(bpPath)) {
    const bpPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await bpPage.goto(pathToFileURL(bpPath).href, { waitUntil: 'networkidle' });
    await bpPage.waitForTimeout(300);
    await bpPage.screenshot({ path: path.join(outDir, 'blueprint-1440.png') });
    await bpPage.close();
  }

  // 2. Capture Live App across Desktop, Laptop & Mobile Landscape
  const targets = [
    { name: 'live-1440',       width: 1440, height: 900 },
    { name: 'live-1280',       width: 1280, height: 720 },
    { name: 'live-mobile-844', width: 844,  height: 390 },
  ];

  for (const vp of targets) {
    const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
    page.on('pageerror', (err) => report.errors.push(`${vp.name}: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') report.errors.push(`${vp.name} console.error: ${msg.text()}`);
    });

    await page.goto(liveUrl, { waitUntil: 'networkidle', timeout: 15000 });
    await page.waitForTimeout(450);

    // Check broken images
    const broken = await page.evaluate(() =>
      Array.from(document.querySelectorAll('img'))
        .filter((img) => !img.complete || img.naturalWidth === 0)
        .map((img) => img.getAttribute('src') || img.alt || 'unknown-img')
    );
    if (broken.length) report.brokenImages.push({ viewport: vp.name, broken });

    // Check card-vs-stool and puck-vs-card bounding-box collisions if table is open
    const overlaps = await page.evaluate(() => {
      const box = (el) => el.getBoundingClientRect();
      const intersect = (a, b, pad = 2) =>
        !(a.right - pad < b.left || a.left + pad > b.right || a.bottom - pad < b.top || a.top + pad > b.bottom);

      const issues = [];
      const seats = Array.from(document.querySelectorAll('.kyoto-seat, [data-qa="seat"]'));
      const cards = Array.from(document.querySelectorAll('.opp-cards, .hero-cards, [data-qa="hole-cards"]'));
      const pucks = Array.from(document.querySelectorAll('.dealer-puck, [data-qa="dealer-puck"]'));

      seats.forEach((s, si) => {
        const sb = box(s);
        cards.forEach((c, ci) => {
          if (intersect(sb, box(c), 4)) issues.push(`seat[${si}] overlaps cards[${ci}]`);
        });
      });
      pucks.forEach((p, pi) => {
        const pb = box(p);
        cards.forEach((c, ci) => {
          if (intersect(pb, box(c), 2)) issues.push(`dealerPuck[${pi}] overlaps cards[${ci}]`);
        });
      });
      return issues;
    });
    if (overlaps.length) report.overlaps.push({ viewport: vp.name, overlaps });

    const outPath = path.join(outDir, `${vp.name}.png`);
    await page.screenshot({ path: outPath });
    report.viewports.push({ name: vp.name, file: `.claude/qa-screenshots/${vp.name}.png` });
    await page.close();
  }
} finally {
  await browser.close();
}

fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
if (report.errors.length > 0 || report.brokenImages.length > 0) {
  process.exit(1);
}
