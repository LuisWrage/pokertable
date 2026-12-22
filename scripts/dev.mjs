/**
 * The whole site on this computer: `npm run dev`, then open http://localhost:5173
 *   - Vite shows the pages and updates them while you edit (:5173)
 *   - the server with tables, matchmaking, ledger and login runs like on Cloudflare (:8787)
 *   - a stand-in answers instead of Google and Discord (:9999)
 * Everything is stored in .wrangler/ on this computer; the real site and its database are never touched.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const CONFIG = ['--local', '--config', 'wrangler.local.jsonc'];
const env = { ...process.env, WRANGLER_SEND_METRICS: 'false' };
const options = { env, shell: process.platform === 'win32' };

mkdirSync('dist', { recursive: true }); // the server wants the folder of the finished pages, even an empty one
const tables = spawnSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'LEDGER_DB', ...CONFIG], { ...options, stdio: ['ignore', 'inherit', 'inherit'] });
if (tables.status) process.exit(tables.status);

const running = [
  ['npx', ['vite']],
  ['npx', ['wrangler', 'dev', ...CONFIG, '--port', '8787']],
  ['node', ['scripts/qa/oauth-mock.mjs', '9999']],
].map(([command, args]) => spawn(command, args, { ...options, stdio: ['ignore', 'inherit', 'inherit'] }));

const stop = (code = 0) => {
  for (const child of running) child.kill();
  process.exit(code);
};
for (const child of running) child.on('exit', (code) => stop(code ?? 0));
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
