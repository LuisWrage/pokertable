/**
 * Browser checks on the finished pages in dist/ (npm run build first).
 *   node scripts/qa/run-all.mjs              every check
 *   node scripts/qa/run-all.mjs --core       the short set that npm run check and GitHub run
 *   node scripts/qa/run-all.mjs showdown     only the checks whose command contains the word
 * Several run at once (QA_LANES), the ones that measure speed or exact moments alone at the end. Checks with two people
 * and accounts need the whole site: `npm run dev` is used when it runs, and started for them when it does not. Pictures, the log of
 * every check and a table of results: .claude/qa-screenshots/. Exits 1 as soon as one check did.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { preview } from 'vite';
import { OUT } from './harness.mjs';

const CORE = 'core';
const ALONE = 'alone';
/** Plays against the local server instead of the finished pages. */
const SERVER = 'server';
const LOCAL_SITE = 'http://localhost:5173';
/** [marks, script, ...arguments] */
const CHECKS = [
  [CORE, 'app-parts'],
  [CORE, 'session-state'],
  [CORE, 'connection-state', '393x852,1366x768'],
  [CORE, 'bet-input'],
  [CORE, 'fields'],
  ['', 'accept-turn', '393x852,402x874,852x393,874x402', '2,4,6,8,9'],
  ['', 'accept-turn', 'all', '6,9'],
  [CORE, 'accept-turn', '360x740,844x390', '9'],
  [CORE, 'accept-turn', '768x1024,1280x633,1366x768', '6'],
  [CORE, 'rotate'],
  [CORE, 'flow', '393x852,375x667', '6'],
  ['', 'flow', '393x852,844x390,852x393', '9'],
  [CORE, 'flows'],
  [CORE, 'stress', '375x667,393x852,852x393', '9'],
  // What Safari leaves of a phone between its bars, upright and on its side.
  [CORE, 'stress', '393x660,734x343', '9', 'stress-safari'],
  [CORE, 'clear-cloth', '360x640,768x1024', '4,6,9'],
  [CORE, 'clear-cloth', '393x660,734x343', '4,6,9', 'clear-cloth-safari'],
  ['', 'clear-cloth'],
  [CORE, 'overlays', '393x852,852x393'],
  [CORE, 'look'],
  [CORE, 'turn-ring'],
  ['', 'keyboard'],
  [CORE, 'table-logic'],
  [CORE, 'swipe-fold'],
  ['', 'public-table'],
  [ALONE, 'table-swipe'],
  [CORE, 'floppy', '393x852:6'],
  [ALONE, 'floppy', '360x740:9,844x390:6,1024x768:9,1440x900:6', 'hand'],
  ['', 'floppy', '1440x900:6', 'understood'],
  ['', 'floppy', '1440x900:6', 'colors'],
  ['', 'settlement-pause'],
  ['', 'winner-identity'],
  [ALONE, 'uncalled-return'],
  ['', 'chip-motion', '393x852,393x660,360x740', '6,9'],
  ['', 'chip-paint', '393x852:6,360x740:9'],
  ['', 'chip-colors', '393x852,1366x768'],
  ['', 'card-motion', '393x852:6,360x740:9,1366x768:6'],
  [CORE, 'three-cards', '393x702,1366x768'],
  ['', 'three-cards', '360x740,844x390'],
  ['', 'fold-frames', '402x874', '9'],
  ['', 'fold-frames', '393x852', '6', 'reduce'],
  ['', 'sticker', '375x667,393x852,440x956', '9'],
  ['', 'sticker', '360x740,402x874', '4'],
  ['', 'sticker-air', '360x740,375x667,393x700,393x852,402x874,440x956', '2,4,6,8,9'],
  [ALONE, 'sticker-glide', '360x640,393x852'],
  ['', 'text-zones', '956x440,1366x768', '8'],
  ['', 'text-zones', '681x390,844x390,1024x768,1280x720,1920x1080', '9'],
  [CORE, 'seat-names', '360x640,683x384f,1093x614f,1920x1080f', '6'],
  ['', 'seat-names', '1366x768f,1708x960f,911x512f,683x384f,2400x1350f,1280x720f,960x540f', '6,9', 'seat-names-mouse'],
  ['', 'seat-names', '700x900f,1024x768,768x1024,375x667,393x852,440x956,667x375,844x390,956x440', '6,9', 'seat-names-touch'],
  ['', 'gallery', '393x852,1366x768', 'table-2,table-6,table-9,table-raise,table-allin-9,table-challenge,table-gone,table-host,table-menu,table-player,table-notice', 'readable-table', 'read'],
  ['', 'gallery', '393x852,1366x768', 'lobby-casual-guest,lobby-create-public,lobby-competitive,lobby-competitive-guest,lobby-challenges,lobby-ranking,lobby-friends-party,lobby-shop,lobby-account,lobby-summary-league', 'readable-lobby', 'read'],
  ['', 'type-sizes', '681x390,844x390,1024x768,1366x768,360x740,393x852', '9'],
  [CORE, 'showdown', '393x852,1366x768'],
  ['', 'showdown', '844x390'],
  ['', 'showdown', '393x852', 'showdown-reduced', 'reduce'],
  [CORE, 'showdown-allin', '393x852'],
  ['', 'showdown-allin', '375x667,844x390,1366x768'],
  ['', 'showdown-allin', '393x852', 'showdown-allin-reduced', 'reduce'],
  [CORE, 'opponent-wins', '393x852,1440x900', '6'],
  [CORE, 'own-win', '393x852,1440x900'],
  [CORE, 'beside-seat', '393x660,734x343,1024x694,1280x633'],
  ['', 'beside-seat'],
  ['', 'opponent-wins', '375x667,844x390,1024x768', '2,9'],
  ['', 'opponent-wins', '360x740,667x375', '9', 'opponent-wins-all', 'all'],
  ['', 'opponent-wins', '393x852,844x390', '6', 'opponent-wins-fold', 'fold'],
  ['', 'shown-hands', '667x375,844x390,1024x768,1366x768'],
  ['', 'cardbacks', '393x852', 'cardbacks'],
  ['', 'cardbacks', '1366x768', 'cardbacks-desktop'],
  ['', 'sounds'],
  ['', 'lobby', '390x844,402x874,844x390'],
  ['', 'lobby-comp', '393x660,734x343,800x393,820x393,844x390,852x393,874x393,896x393,932x393,680x390,740x360,768x1024,1366x768,393x852,375x667'],
  [CORE, 'lobby-casual', '393x660,734x343,375x667,360x740,1366x768'],
  ['', 'lobby-casual', '393x852,440x956,844x390,768x1024'],
  [CORE, 'lobby-room'],
  [CORE, 'lobby-top'],
  ['', 'lobby-match'],
  [CORE, 'lobby-sheets', '375x667,1366x768', 'lobby-ranking', 'rangliste'],
  ['', 'lobby-reach'],
  ['', 'lobby-sheets', '375x667,1366x768'],
  ['', 'lobby-sheets', '393x852,844x390'],
  ['', 'land-states', '852x393', '9'],
  ['', 'win-label', '375x667,393x852,440x956', '2,6,9'],
  [CORE, 'player-window', '393x702,734x343,844x390,1440x900'],
  ['', 'player-window', '375x667,360x740,667x375,932x430,1024x768,1366x768'],
  [CORE, 'share-hand', '393x852,1440x900'],
  ['', 'share-hand', '360x740,844x390,1024x768'],
  ['', 'cosmetics', '393x852,1440x900'],
  ['', 'table-skin', '393x852,844x390,1440x900'],
  ['', 'bot-looks', '1440x900,1024x768,844x390,393x852'],
  [CORE + SERVER, 'account-flow'],
  [CORE + SERVER, 'app-local'],
  [CORE + SERVER, 'friends-local'],
  [CORE + SERVER, 'challenges-local'],
  [CORE + SERVER, 'refill-local'],
  ['', 'evening'],
  [CORE + SERVER, 'share-hand-local'],
  [CORE + SERVER, 'evening-local'],
  [CORE + SERVER, 'planned-evening-local', '393x852'],
  [SERVER, 'planned-evening-local', '844x390'],
  [SERVER, 'planned-evening-local', '1440x900'],
  [SERVER, 'run-twice-local'],
  ['', 'time-reserve'],
  ['', 'status-line'],
  ['', 'motion'],
  ['', 'table-motion'],
  ['', 'lost-call'],
  [CORE + SERVER, 'tournament-local'],
  [SERVER, 'tournament-local', '844x390', '393x852'],
  [SERVER, 'notifications-local'],
  [SERVER, 'open-table-local'],
  // Alone: a public table that another check opens would be the next one offered.
  [SERVER + ALONE, 'public-table-local'],
  [SERVER + ALONE, 'match-e2e-local'],
  [SERVER + ALONE, 'ledger-play'],
  [ALONE, 'perf', '393x852:9,375x667:9,1366x768:6'],
  // Needs the WebKit driver of a Linux desktop, see webkit.mjs; reports "skipped" where that is missing.
  [ALONE, 'webkit'],
];

const args = process.argv.slice(2);
const core = args.includes('--core');
const word = args.find((a) => !a.startsWith('--')) ?? '';
const lanes = Number(process.env.QA_LANES ?? Math.min(4, os.availableParallelism()));

const dir = path.join(OUT, 'report');
fs.mkdirSync(dir, { recursive: true });
const site = process.env.QA_BASE ? null : await preview({ preview: { port: 4175, proxy: {} }, logLevel: 'error' });
const env = { ...process.env, QA_BASE: process.env.QA_BASE ?? site.resolvedUrls.local[0].replace(/\/$/, '') };

const rows = [];
function run([marks, script, ...rest]) {
  const command = [script, ...rest].join(' ');
  const log = path.join(dir, `${command.replace(/[^\w-]+/g, '_').slice(0, 90)}.txt`);
  const out = fs.openSync(log, 'w');
  const started = Date.now();
  return new Promise((resolve) => {
    const child = spawn('node', [`scripts/qa/${script}.mjs`, ...rest], { env: marks.includes(SERVER) ? { ...env, QA_BASE: LOCAL_SITE } : env, stdio: ['ignore', out, out] });
    const hangs = setTimeout(() => child.kill(), 10 * 60_000);
    child.on('exit', (code, signal) => {
      clearTimeout(hangs);
      fs.closeSync(out);
      const lines = fs.readFileSync(log, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean);
      const row = { command, exit: code ?? signal, seconds: Math.round((Date.now() - started) / 1000), summary: lines.at(-1) ?? '' };
      rows.push(row);
      const mark = row.exit !== 0 ? 'FAIL' : row.summary.startsWith('skipped') ? 'skip' : 'ok  ';
      console.log(`${mark} ${String(row.seconds).padStart(4)}s  ${command}`);
      if (row.exit !== 0) for (const l of complaints(lines)) console.log(`             ${l.slice(0, 220)}`);
      resolve();
    });
  });
}

const answers = (url) => fetch(url).then((r) => r.ok, () => false);
const siteRuns = async () => (await answers(`${LOCAL_SITE}/api/match/list?pool=practice&tier=basalt`)) && answers('http://localhost:9999/set?user=Mia');

/** The whole site on this computer; null when somebody else has it running already. */
async function startServer() {
  if (await siteRuns()) return null;
  const out = fs.openSync(path.join(dir, 'server.txt'), 'w');
  const child = spawn('node', ['scripts/dev.mjs'], { stdio: ['ignore', out, out] });
  for (const end = Date.now() + 90_000; Date.now() < end; await new Promise((r) => setTimeout(r, 500))) {
    if (await siteRuns()) return child;
    if (child.exitCode !== null) break;
  }
  child.kill();
  console.error(`The local server did not start, see ${path.join(dir, 'server.txt')}`);
  process.exit(1);
}

/** What a failed check has to say: its own complaints ("FAIL …", "- …" below a scene), else its last lines. */
function complaints(lines) {
  const said = lines.filter((l, i) => /^FAIL|^- |✗|Error:/.test(l) || /PROBLEMS|clipped values/.test(l) || /PROBLEMS|clipped values/.test(lines[i - 1] ?? ''));
  return said.length ? said.slice(0, 16) : lines.slice(-6);
}

const chosen = CHECKS.filter((c) => (!core || c[0].includes(CORE)) && c.slice(1).join(' ').includes(word));
const server = chosen.some((c) => c[0].includes(SERVER)) ? await startServer() : null;
const together = chosen.filter((c) => !c[0].includes(ALONE));
await Promise.all(Array.from({ length: lanes }, async () => {
  for (let next = together.shift(); next; next = together.shift()) await run(next);
}));
for (const check of chosen.filter((c) => c[0].includes(ALONE))) await run(check);
await site?.close();
server?.kill();

const table = rows.map((r) => `| ${r.exit} | ${r.seconds}s | \`${r.command}\` | ${r.summary.replace(/\|/g, '/').slice(0, 90)} |`);
fs.writeFileSync(path.join(dir, 'results.md'), ['| Exit | Dauer | Prüfung | Letzte Zeile |', '| --- | --- | --- | --- |', ...table, ''].join('\n'));
const bad = rows.filter((r) => r.exit !== 0).length;
const skipped = rows.filter((r) => r.exit === 0 && r.summary.startsWith('skipped')).length;
console.log(bad ? `\n${bad} of ${rows.length} checks failed` : `\nall ${rows.length - skipped} checks passed${skipped ? `, ${skipped} skipped` : ''}`);
process.exit(bad ? 1 : 0);
