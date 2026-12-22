/**
 * Everything that has to hold before a change goes online: npm run check
 * Types (site and server), code rules, tests, the finished build, then the most important ways through the site in a
 * real browser. The first step that fails ends it. `--all` runs every browser check instead of the short set.
 */
import { spawnSync } from 'node:child_process';

const browser = process.argv.includes('--all') ? [] : ['--core'];
const STEPS = [
  ['Typen', 'npm', 'run', 'typecheck'],
  ['Code-Regeln', 'npm', 'run', 'lint'],
  ['Tests', 'npm', 'test'],
  ['Build', 'npx', 'vite', 'build'],
  ['Browser', 'node', 'scripts/qa/run-all.mjs', ...browser],
];

for (const [name, command, ...args] of STEPS) {
  console.log(`\n── ${name} ──`);
  const { status } = spawnSync(command, args, { stdio: 'inherit', shell: process.platform === 'win32' });
  if (status !== 0) {
    console.error(`\n${name}: nicht bestanden.`);
    process.exit(1);
  }
}
console.log('\nAlles bestanden.');
