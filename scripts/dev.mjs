/**
 * The whole site on this computer: `npm run dev`, then open http://localhost:5173
 *   - Vite shows the pages and updates them while you edit (:5173)
 *   - the server with tables, matchmaking, ledger and login runs like on Cloudflare (:8787)
 *   - a stand-in answers instead of Google and Discord (:9999)
 * `node scripts/dev.mjs --built` leaves Vite out: http://localhost:8787 then shows the finished pages in dist/.
 * Everything is stored in .wrangler/ on this computer; the real site and its database are never touched.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const VITE = 'node_modules/vite/bin/vite.js';
const WRANGLER = 'node_modules/wrangler/bin/wrangler.js';
const CONFIG = ['--local', '--config', 'wrangler.local.jsonc'];
const options = { env: { ...process.env, WRANGLER_SEND_METRICS: 'false' }, stdio: ['ignore', 'inherit', 'inherit'] };

mkdirSync('dist', { recursive: true }); // the server wants the folder of the finished pages, even an empty one
const tables = spawnSync(process.execPath, [WRANGLER, 'd1', 'migrations', 'apply', 'LEDGER_DB', ...CONFIG], options);
if (tables.status) process.exit(tables.status);

const running = [
  ...(process.argv.includes('--built') ? [] : [[VITE]]),
  [WRANGLER, 'dev', ...CONFIG, '--port', '8787'],
  ['scripts/qa/oauth-mock.mjs', '9999'],
].map((args) => spawn(process.execPath, args, options));

const stop = (code = 0) => {
  for (const child of running) child.kill();
  process.exit(code);
};
for (const child of running) child.on('exit', (code) => stop(code ?? 0));
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
