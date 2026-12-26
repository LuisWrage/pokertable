/**
 * New chips for Ranking Points against `npm run dev`: a signed-in player without chips pays with RP, a lost answer is
 * made good without paying twice, the second refill of the day is dearer, and without RP there are free chips once.
 *   NO_PROXY=localhost node scripts/qa/refill-local.mjs [tag]
 */
import { spawnSync } from 'node:child_process';
import { launch, BASE, settle, shot } from './harness.mjs';

const tag = process.argv[2] ?? 'refill-local';
const MOCK = process.env.QA_OAUTH_MOCK ?? 'http://localhost:9999';
const PROFILE = 'kyoto_competitive_profile_v1';
const fails = [];
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) fails.push(what);
};
const person = `Mina${Array.from({ length: 8 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('')}`;

const browser = await launch();
const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
page.on('pageerror', (e) => check(false, `page error ${e.message}`));
await page.goto(`${MOCK}/set?user=${person}`);
await page.goto(`${BASE}/`);
await page.locator('[data-qa="account"]').click();
await page.locator('[data-qa="signin-google"]').click();
await page.waitForURL(`${BASE}/`);
await settle(page, 1200);

const account = await page.evaluate(() => fetch('/api/account/me').then((r) => r.json()));
const season = (await page.evaluate(() => fetch('/api/challenges').then((r) => r.json()))).seasonId;
const seeded = spawnSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'd1', 'execute', 'LEDGER_DB', '--local', '--config', 'wrangler.local.jsonc', '--command',
  `INSERT INTO account_seasons(account_id, season, rp, progress, version, updated_ms) VALUES ('${account.account.id}', '${season}', 303, '{}', 1, 1)`], { encoding: 'utf8' });
if (seeded.status) throw new Error(seeded.stdout + seeded.stderr);

const profile = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), PROFILE);
const main = page.locator('[data-qa="competitive-start"]');
/** The chips are gone; the lobby opens anew. */
async function broke() {
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), bankroll: 0 })), PROFILE);
  await page.reload();
  await page.locator('[data-qa="mode-competitive"]').click();
  await settle(page, 1200);
}

await broke();
check((await main.innerText()) === 'Chips auffüllen', 'without chips the main button offers new ones');
await main.click();
check((await page.locator('[data-qa="refill-line"]').innerText()).includes('wieder in Bronze'), 'the question says that the league falls');
check((await profile()).rp === 303, 'asking costs nothing');
await page.locator('[data-qa="refill-cancel"]').click();
check((await main.innerText()) === 'Chips auffüllen', '"Abbrechen" takes the question back');

// The server takes the RP, but its answer never arrives.
await page.route('**/api/chips/refill', async (route) => { await route.fetch(); await route.abort(); }, { times: 1 });
await main.click();
await main.click();
await page.locator('[data-qa="refill-line"]', { hasText: 'Keine Antwort' }).waitFor();
check((await profile()).bankroll === 0, 'no chips without an answer');
await main.click();
await page.waitForFunction((key) => JSON.parse(localStorage.getItem(key)).bankroll > 0, PROFILE);
let now = await profile();
check(now.bankroll === 2000 && now.rp === 298, `the second try brings the chips and is paid once (${now.bankroll} chips, ${now.rp} RP)`);
await settle(page, 600);
check((await main.innerText()) === 'Platz nehmen', 'the seat is open again');
await shot(page, `${tag}/refilled`);

await broke();
check((await page.locator('[data-qa="refill-note"]').innerText()).replace(/\s+/g, ' ').includes('10 RP'), 'the second refill of the day costs 10 RP');
await main.click();
await main.click();
await page.waitForFunction((key) => JSON.parse(localStorage.getItem(key)).bankroll > 0, PROFILE);
now = await profile();
check(now.bankroll === 2000 && now.rp === 288, `and takes them (${now.rp} RP)`);
await page.reload();
await settle(page, 1200);
now = await profile();
check(now.bankroll === 2000 && now.rp === 288, 'a reload changes nothing');

await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall refill checks passed');
process.exit(fails.length ? 1 : 0);
