/**
 * "Tisch erstellen" against the local worker: public table created in the lobby, seats fill up, a stranger and an
 * invited guest open it; private table stays empty; a friend is faster than the creator.
 *   npm run build && WRANGLER_SEND_METRICS=false npx wrangler dev --local --config wrangler.local.jsonc --port 8787
 *   NO_PROXY=localhost node scripts/qa/open-table-local.mjs [outDir]
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { textAudit } from './text-audit.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const APP = process.env.BASE ?? 'http://localhost:8787';
const out = process.argv[2] ?? '/tmp/qa-open-table';
mkdirSync(out, { recursive: true });
const SIZES = { desktop: { width: 1440, height: 900 }, laptop: { width: 1366, height: 768 }, phone: { width: 393, height: 852 }, small: { width: 375, height: 667 }, flat: { width: 852, height: 393 } };
const fails = [];
const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) fails.push(text); };
const browser = await chromium.launch();

async function open(size, path, name) {
  const viewport = SIZES[size];
  const touch = viewport.width < 900;
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, hasTouch: touch, isMobile: touch });
  await ctx.addInitScript((n) => localStorage.setItem('pokerclub:name', n), name);
  const page = await ctx.newPage();
  page.wire = [];
  page.on('pageerror', (e) => check(false, `${size} ${name}: page error ${e.message}`));
  page.on('websocket', (ws) => ws.on('framereceived', (f) => page.wire.push(String(f.payload))));
  await page.goto(APP + path);
  await page.waitForTimeout(1200);
  return page;
}
const state = (page) => JSON.parse(page.wire.filter((f) => f.includes('"state:sync"')).at(-1)).state;
const seated = (page) => state(page).seats.filter(Boolean).length;
const shot = (page, file) => page.screenshot({ path: `${out}/${file}.jpg`, type: 'jpeg', quality: 80 });
// A long guest name ends in an ellipsis on a small stool by design.
const audit = async (page, what) => { const p = (await page.evaluate(textAudit)).filter((x) => !(page.wire.length && state(page).seats.some((s) => s && x.startsWith(`"${s.name}" is cut`)))); check(p.length === 0, `${what}: text ${p.join(' | ')}`); };
const qa = (page, id) => page.locator(`[data-qa="${id}"]`).first();

async function create(size, access) {
  const page = await open(size, '/', 'Luis');
  await shot(page, `${size}-1-lobby`);
  await audit(page, `${size} lobby`);
  await qa(page, 'casual-create-open').click();
  await qa(page, `access-${access}`).click();
  await page.waitForTimeout(300);
  check((await page.getByText(/bots/i).count()) === 0, `${size}: no word about bots in the form`);
  await shot(page, `${size}-2-form-${access}`);
  await audit(page, `${size} form ${access}`);
  await qa(page, 'casual-create').click();
  await qa(page, 'casual-enter').waitFor();
  await shot(page, `${size}-3-created-${access}`);
  await audit(page, `${size} created ${access}`);
  const link = await page.locator('#lobby-invite').inputValue();
  await qa(page, 'casual-enter').click();
  await page.waitForTimeout(1500);
  return { page, path: new URL(link).pathname };
}

async function publicRun(size) {
  const { page: host, path } = await create(size, 'public');
  check(/^\/room\/CLUB-\w{5}-\w{6}$/.test(path), `${size}: invite link carries the key`);
  await shot(host, `${size}-4-empty`);
  await qa(host, 'casual-play').click();
  await host.waitForTimeout(700);
  check(seated(host) === 1 && state(host).seats.some((s) => s?.isHost), `${size}: host sits alone first`);
  await shot(host, `${size}-5-alone`);
  const end = Date.now() + 70_000;
  while (seated(host) < 3 && Date.now() < end) await host.waitForTimeout(500);
  check(seated(host) >= 2, `${size}: guests arrive (${seated(host)} seated)`);
  await shot(host, `${size}-6-filled`);
  const stranger = await open(size, path.replace(/-\w{6}$/, ''), 'Fremd');
  await shot(stranger, `${size}-7-stranger`);
  check((await qa(stranger, 'bb-hint').innerText()).replace(/\s+/g, ' ').trim() === 'Big Blind: 10', `${size}: BB is spelled out`);
  check(await qa(stranger, 'next-table').isVisible() && (await qa(stranger, 'invite').count()) === 0, `${size}: stranger sees next table, no invite`);
  await audit(stranger, `${size} stranger`);
  const hits = await stranger.evaluate(() => {
    const parts = [...document.querySelectorAll('.casual-watch > *')].map((e) => e.getBoundingClientRect());
    return [...document.querySelectorAll('.kyoto-stool-img, [data-qa="empty-seat"]')].filter((el) => {
      const s = el.getBoundingClientRect();
      const x = s.left + s.width / 2, y = s.top + s.height / 2;
      return parts.some((p) => Math.hypot(Math.max(p.left - x, 0, x - p.right), Math.max(p.top - y, 0, y - p.bottom)) < s.width / 2);
    }).length;
  });
  check(hits === 0, `${size}: watch controls clear of every stool (${hits} hit)`);
  const friend = await open(size, path, 'Freund');
  check(await qa(friend, 'watch-invite').isVisible(), `${size}: invited guest can invite`);
  const wire = [...host.wire, ...stranger.wire].join('');
  check(!/isBot|isExplicitBot|"bot-/.test(wire) && !wire.includes(path.slice(-6)), `${size}: wire names no bot and no key`);
  await qa(friend, 'casual-play').click();
  for (let i = 0; i < 90 && !state(friend).seats.some((s) => s?.name === 'Freund'); i++) await friend.waitForTimeout(500);
  check(state(friend).seats.some((s) => s?.name === 'Freund'), `${size}: invited guest sits`);
  for (const p of [host, stranger, friend]) await p.context().close();
}

async function privateRun(size) {
  const { page, path } = await create(size, 'private');
  check(/^\/room\/CLUB-\w{5}$/.test(path), `${size}: private link`);
  await shot(page, `${size}-8-private`);
  if (size === 'desktop') { await page.waitForTimeout(40_000); check(seated(page) === 0, 'private: nobody joins on their own'); }
  await page.context().close();
}

const sit = async (page) => {
  await qa(page, 'empty-seat').click();
  await page.getByRole('button', { name: 'Platz nehmen' }).click();
  await page.waitForTimeout(800);
};

/** The friend opens the link while the creator still stands in the lobby. */
async function fasterFriend(size) {
  const host = await open(size, '/', 'Luis');
  await qa(host, 'casual-create-open').click();
  await host.getByRole('radio', { name: '25/50' }).click();
  await host.getByRole('radio', { name: '4', exact: true }).click();
  await host.getByRole('button', { name: 'Timer und Passwort' }).click();
  await host.locator('#lobby-pw').fill('pizza');
  await qa(host, 'casual-create').click();
  await qa(host, 'casual-enter').waitFor();
  const path = new URL(await host.locator('#lobby-invite').inputValue()).pathname;
  const friend = await open(size, path, 'Freund');
  check(!friend.wire.some((f) => f.includes('"state:sync"')), 'faster friend: is asked for the password first');
  await friend.locator('input[type="password"]').fill('pizza');
  await friend.keyboard.press('Enter');
  await friend.waitForTimeout(1500);
  const rules = state(friend).config;
  check(rules.smallBlind === 25 && rules.bigBlind === 50 && rules.maxSeats === 4, `faster friend: finds the rules (${rules.smallBlind}/${rules.bigBlind}, ${rules.maxSeats} seats)`);
  await sit(friend);
  check(state(friend).seats.some((s) => s?.name === 'Freund'), 'faster friend: sits down first');
  await qa(host, 'casual-enter').click();
  await host.waitForTimeout(1500);
  await sit(host);
  check(state(host).seats.find((s) => s?.isHost)?.name === 'Luis', 'faster friend: the creator is still the host');
  await shot(host, `${size}-9-faster-friend`);
  for (const p of [host, friend]) await p.context().close();
}

const only = process.env.SIZES?.split(',') ?? Object.keys(SIZES); // e.g. SIZES=laptop,flat
await Promise.all([...only.map(publicRun), privateRun('desktop'), privateRun('small'), fasterFriend('desktop')]);
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall open table checks passed');
process.exit(fails.length ? 1 : 0);
