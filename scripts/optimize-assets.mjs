#!/usr/bin/env node
/**
 * Production Asset Optimizer (PNG/JPG -> trimmed WebP + Favicon + Apple Touch Icon + OG Share Card)
 * Usage:
 *   npm i -D sharp
 *   node scripts/optimize-assets.mjs
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const RAW_RASTER = path.resolve('raw-assets/raster');
const RAW_EMOJIS = path.resolve('raw-assets/emojis');
const OUT_RASTER = path.resolve('public/assets/raster');
const OUT_EMOJIS = path.resolve('public/assets/emojis');
const OUT_PUBLIC = path.resolve('public');

const RASTER_JOBS = [
  { inFile: 'table-topdown.png', outFile: 'table-topdown.webp', width: 1920, trim: true,  quality: 88 },
  { inFile: 'stool-topdown.png', outFile: 'stool-topdown.webp', width: 512,  trim: true,  quality: 86 },
  { inFile: 'card-back.png',     outFile: 'card-back.webp',     width: 420,  trim: true,  quality: 88 },
  { inFile: 'club-emblem.png',   outFile: 'club-emblem.webp',   width: 512,  trim: true,  quality: 90 },
  { inFile: 'floor-wood.jpg',    outFile: 'floor-wood.webp',    width: 1920, trim: false, quality: 82 },
];

const EMOJI_NAMES = ['sweat', 'thinking', 'laugh', 'cool', 'fire', 'clap', 'salt', 'skull'];

async function exists(p) {
  try { await fs.access(p); return true; } catch { return false; }
}

async function main() {
  await fs.mkdir(OUT_RASTER, { recursive: true });
  await fs.mkdir(OUT_EMOJIS, { recursive: true });

  console.log('=== 1. Optimizing Core Salon Raster Assets -> WebP ===');
  for (const job of RASTER_JOBS) {
    const src = path.join(RAW_RASTER, job.inFile);
    if (!(await exists(src))) {
      console.warn(`  [MISSING] ${src} — lege die Bilddatei aus dem Chat hier ab.`);
      continue;
    }
    let pipe = sharp(src);
    if (job.trim) pipe = pipe.trim({ threshold: 10 });
    await pipe
      .resize({ width: job.width, withoutEnlargement: true })
      .webp({ quality: job.quality, effort: 6 })
      .toFile(path.join(OUT_RASTER, job.outFile));
    console.log(`  [OK] ${job.inFile} -> public/assets/raster/${job.outFile}`);
  }

  console.log('\n=== 2. Optimizing 8 AAA Poker Reaction Stickers -> 256px WebP ===');
  for (const name of EMOJI_NAMES) {
    const src = path.join(RAW_EMOJIS, `${name}.png`);
    if (!(await exists(src))) {
      console.warn(`  [MISSING] ${src}`);
      continue;
    }
    await sharp(src)
      .trim({ threshold: 10 })
      .resize({ width: 256, height: 256, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .webp({ quality: 88, effort: 6 })
      .toFile(path.join(OUT_EMOJIS, `${name}.webp`));
    console.log(`  [OK] ${name}.png -> public/assets/emojis/${name}.webp`);
  }

  // 3. Auto-generate Favicon, Apple Touch Icon & WhatsApp/Discord OG Share Image (1200x630)
  const emblemSrc = path.join(RAW_RASTER, 'club-emblem.png');
  const floorSrc = path.join(RAW_RASTER, 'floor-wood.jpg');

  if (await exists(emblemSrc)) {
    console.log('\n=== 3. Generating Favicon, Apple Touch Icon & OG Share Card ===');
    await sharp(emblemSrc).trim({ threshold: 10 }).resize(64, 64).png().toFile(path.join(OUT_PUBLIC, 'favicon.png'));
    await sharp(emblemSrc).trim({ threshold: 10 }).resize(180, 180).png().toFile(path.join(OUT_PUBLIC, 'apple-touch-icon.png'));
    console.log('  [OK] public/favicon.png & public/apple-touch-icon.png');

    if (await exists(floorSrc)) {
      const emblemOverlay = await sharp(emblemSrc).trim({ threshold: 10 }).resize(340, 340).png().toBuffer();
      await sharp(floorSrc)
        .resize(1200, 630, { fit: 'cover' })
        .modulate({ brightness: 0.72 })
        .composite([{ input: emblemOverlay, gravity: 'center' }])
        .jpeg({ quality: 88 })
        .toFile(path.join(OUT_PUBLIC, 'og-share.jpg'));
      console.log('  [OK] public/og-share.jpg (1200x630 WhatsApp/Discord Preview)');
    }
  }

  console.log('\nDone! Alle WebP-Assets sind produktionsfertig.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
