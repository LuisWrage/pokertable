#!/usr/bin/env node
/**
 * Closed-Loop Visual Verification for Kyoto Indigo Lobby
 * Captures the Golden Lobby Blueprint AND the Live App Lobby across Desktop, Laptop & Mobile Portrait.
 * Usage: node scripts/visual-verify-lobby.mjs [http://localhost:5173]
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
  console.error('Playwright not installed. Run: npm i -D playwright && npx playwright install chromium');
  process.exit(1);
}

const browser = await playwright.chromium.launch();
const report = { liveUrl, viewports: [], errors: [], brokenImages: [] };

try {
  const bpPath = path.resolve('preview/kyoto-lobby-live-blueprint.html');
  if (fs.existsSync(bpPath)) {
    const bpPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await bpPage.goto(pathToFileURL(bpPath).href, { waitUntil: 'networkidle' });
    await bpPage.waitForTimeout(300);
    await bpPage.screenshot({ path: path.join(outDir, 'lobby-blueprint-1440.png') });
    await bpPage.close();
  }

  const targets = [
    { name: 'lobby-live-1440',       width: 1440, height: 900 },
    { name: 'lobby-live-1280',       width: 1280, height: 720 },
    { name: 'lobby-live-mobile-390', width: 390,  height: 844 },
  ];

  for (const vp of targets) {
    const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
    page.on('pageerror', (err) => report.errors.push(`${vp.name}: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') report.errors.push(`${vp.name} console.error: ${msg.text()}`);
    });

    await page.goto(liveUrl, { waitUntil: 'networkidle', timeout: 15000 });
    await page.waitForTimeout(400);

    const broken = await page.evaluate(() =>
      Array.from(document.querySelectorAll('img'))
        .filter((img) => !img.complete || img.naturalWidth === 0)
        .map((img) => img.getAttribute('src') || img.alt || 'unknown-img')
    );
    if (broken.length) report.brokenImages.push({ viewport: vp.name, broken });

    await page.screenshot({ path: path.join(outDir, `${vp.name}.png`) });
    report.viewports.push({ name: vp.name, file: `.claude/qa-screenshots/${vp.name}.png` });
    await page.close();
  }
} finally {
  await browser.close();
}

fs.writeFileSync(path.join(outDir, 'lobby-report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
if (report.errors.length > 0 || report.brokenImages.length > 0) process.exit(1);
