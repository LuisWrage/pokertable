/**
 * Runs every check one after another and writes what each process really returned.
 *   node scripts/qa/run-all.mjs [only-substring]
 * Needs the dev server (`npx vite --port 5173`), for perf the built app (`npx vite preview --port 4173`) and for
 * webkit the local worker and the WebKit driver (see webkit.mjs). Result: .claude/qa-screenshots/report/exit-codes.{json,md}
 * The run itself exits 1 as soon as one check did.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { OUT } from './harness.mjs';

const q = (name, ...args) => ['node', `scripts/qa/${name}.mjs`, ...args];
const RUNS = [
  ['npx', 'tsc', '--noEmit'],
  ['npx', 'vitest', 'run'],
  ['npm', 'run', 'build'],
  q('accept-turn', '393x852,402x874,852x393,874x402', '2,4,6,8,9', 'r3-accept-a'),
  q('accept-turn', 'all', '6,9', 'r3-accept-b'),
  q('rotate'),
  q('flow', '393x852,375x667', '6', 'r3-flow'),
  q('flow', '393x852,844x390,852x393', '9', 'r3-flow9'),
  q('flows'),
  q('stress', '393x852,852x393', '9', 'r3-stress'),
  q('overlays', '393x852,852x393'),
  q('table-logic'),
  q('swipe-fold'),
  q('chip-motion', '393x852,393x660,360x740', '6,9'),
  q('chip-paint', '393x852:6,360x740:9'),
  q('chip-colors', '393x852,1366x768'),
  q('card-motion', '393x852:6,360x740:9,1366x768:6'),
  q('fold-frames', '402x874', '9'),
  q('fold-frames', '393x852', '6', 'reduce'),
  q('sticker', '375x667,393x852,440x956', '9'),
  q('sticker', '360x740,402x874', '4'),
  q('sticker-air', '375x667', '9', 'r3-sticker-air-375'),
  q('sticker-air', '360x740,375x667,393x700,393x852,402x874,440x956', '2,4,6,8,9', 'r3-sticker-air'),
  q('text-zones', '956x440,1366x768', '8', 'r3-text'),
  q('text-zones', '681x390,844x390,1024x768,1280x720,1920x1080', '9', 'r3-text'),
  q('type-sizes', '681x390,844x390,1024x768,1366x768,360x740,393x852', '9'),
  q('showdown', '393x852,844x390,1366x768', 'r3-showdown'),
  q('showdown', '393x852', 'r3-showdown', 'reduce'),
  q('showdown-allin', '393x852,375x667,844x390,1366x768', 'r3-allin'),
  q('showdown-allin', '393x852', 'r3-allin', 'reduce'),
  q('cardbacks', '393x852', 'r3-cardbacks'),
  q('cardbacks', '1366x768', 'r3-cardbacks-desktop'),
  q('sounds'),
  q('lobby', '390x844,402x874,844x390', 'r3-lobby'),
  q('lobby-comp', '800x393,820x393,844x390,852x393,874x393,896x393,932x393,680x390,740x360,768x1024,1366x768,393x852,375x667', 'r3-lobby-comp'),
  q('lobby-casual', '375x667,360x740,393x852,440x956,844x390,768x1024,1366x768', 'r3-lobby-casual'),
  q('lobby-sheets', '375x667,393x852,844x390,1366x768', 'r3-lobby-sheets'),
  q('before', '393x852,375x667,852x393,1366x768', '9', 'r3-overview'),
  q('land-states', '852x393', '9', 'r3-land'),
  q('win-label', '375x667,393x852,440x956', '2,6,9', 'r3-win-label'),
  q('cosmetics', '393x852,1440x900', 'r3-cosmetics'),
  q('bot-looks', '1440x900,393x852', 'r3-bot-looks'),
  // Production build: `npx vite preview --port 4173` (the dev server runs React in development mode).
  { env: { QA_BASE: 'http://localhost:4173' }, cmd: q('perf', '393x852:9,375x667:9,1366x768:6', 'r3-perf') },
  // WebKitGTK over WebDriver; see webkit.mjs for what it needs.
  q('webkit', 'r3-webkit'),
];

const only = process.argv[2];
const dir = path.join(OUT, 'report');
fs.mkdirSync(dir, { recursive: true });
const rows = [];
for (const run of RUNS) {
  const cmd = Array.isArray(run) ? run : run.cmd;
  const env = Array.isArray(run) ? process.env : { ...process.env, ...run.env };
  const line = cmd.join(' ');
  if (only && !line.includes(only)) continue;
  const t0 = Date.now();
  const r = spawnSync(cmd[0], cmd.slice(1), { encoding: 'utf8', env, timeout: 45 * 60 * 1000, maxBuffer: 256 * 1024 * 1024 });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  const code = r.status ?? (r.signal ? `signal ${r.signal}` : 'no exit');
  const lines = out.split('\n');
  const failed = lines.filter((l) => /^FAIL|✗| FAILED|^\s*×/.test(l)).slice(0, 12);
  const summary = lines.map((l) => l.trim()).filter(Boolean).slice(-1)[0] ?? '';
  rows.push({ command: line, exit: code, seconds: Math.round((Date.now() - t0) / 1000), ok: lines.filter((l) => /^ok /.test(l)).length, summary, failed });
  fs.writeFileSync(path.join(dir, `log-${String(rows.length).padStart(2, '0')}.txt`), `$ ${line}\n${out}\nexit ${code}\n`);
  console.log(`exit ${code}  ${String(rows.at(-1).seconds).padStart(4)}s  ${line}`);
  for (const f of failed) console.log(`        ${f.trim()}`);
  fs.writeFileSync(path.join(dir, 'exit-codes.json'), JSON.stringify(rows, null, 2));
}
const md = ['| Exit | Dauer | Befehl | Letzte Zeile |', '| --- | --- | --- | --- |', ...rows.map((r) => `| ${r.exit} | ${r.seconds}s | \`${r.command}\` | ${r.summary.replace(/\|/g, '/').slice(0, 90)} |`)];
fs.writeFileSync(path.join(dir, 'exit-codes.md'), `${md.join('\n')}\n`);
const bad = rows.filter((r) => r.exit !== 0);
console.log(bad.length ? `\n${bad.length} of ${rows.length} checks did not exit 0` : `\nall ${rows.length} checks exited 0`);
process.exit(bad.length ? 1 : 0);
