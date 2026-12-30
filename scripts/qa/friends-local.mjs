/**
 * Friends, party and player windows end to end against `npm run dev`: two accounts and a guest, plus simulated players
 * who answer by themselves.
 *   NO_PROXY=localhost node scripts/qa/friends-local.mjs [tag]
 */
import { spawnSync } from 'node:child_process';
import { createServer } from 'vite';
import { launch, BASE, settle, shot } from './harness.mjs';

const tag = process.argv[2] ?? 'friends-local';
const MOCK = process.env.QA_OAUTH_MOCK ?? 'http://localhost:9999';
const fails = [];
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) fails.push(what);
};
/** Letters only: the stand-in knows no other names. A fresh person every run. */
const person = (first) => first + Array.from({ length: 6 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');

const browser = await launch();
async function device(first, account, phone = false) {
  const context = await browser.newContext(phone ? { viewport: { width: 393, height: 702 }, hasTouch: true, isMobile: true } : { viewport: { width: 1366, height: 768 } });
  const who = person(first);
  // Somebody who knows the game: no intro round, no croupier.
  await context.addInitScript((n) => {
    localStorage.getItem('pokerclub:name') ?? localStorage.setItem('pokerclub:name', n);
    localStorage.getItem('pokerclub:recent-rooms') ?? localStorage.setItem('pokerclub:recent-rooms', JSON.stringify([{ code: 'CLUB-QAQAQ', label: 'x', at: 1 }]));
  }, who);
  const page = await context.newPage();
  page.setDefaultTimeout(9000);
  page.on('pageerror', (e) => check(false, `${first}: page error ${e.message}`));
  if (account) {
    await page.goto(`${MOCK}/set?user=${who}`);
    await page.goto(`${BASE}/`);
    await page.locator('[data-qa="account"]').click();
    await page.locator('[data-qa="signin-google"]').click();
    await page.waitForURL(`${BASE}/`);
  } else await page.goto(`${BASE}/`);
  await settle(page, 900);
  page.who = await page.locator('[data-qa="name"]').textContent();
  return page;
}
const qa = (page, name) => page.locator(`[data-qa="${name}"]`);
const shows = async (locator, what, timeout = 12_000) => check(await locator.first().waitFor({ timeout }).then(() => true, () => false), what);
const seats = (page) => page.locator('[data-qa="seat"]');
const socialState = (page) => page.evaluate(() => fetch('/api/social/state').then((r) => r.json()).then((b) => b.state));

const [mina, ole, pia] = await Promise.all([device('Mina', true), device('Ole', true, true), device('Pia', false)]);

// ---- a guest: friends need an account, looking at numbers does not ----
await qa(pia, 'friends-open').click();
await shows(qa(pia, 'friends-gate'), 'the guest reads that friends need an account');
await qa(pia, 'mode-rangliste').click();
await settle(pia, 600);
await pia.locator('.lc-board-scroll .player-name').first().click();
await shows(qa(pia, 'player-window').locator('.pw-best strong'), 'the guest sees the numbers behind a name of the Rangliste');
await qa(pia, 'friend-add').click();
await shows(qa(pia, 'friend-signin'), 'and is told that a friendship needs an account');

// ---- two people at a table of their own ----
await qa(mina, 'mode-casual').click();
await qa(mina, 'casual-create-open').click();
await qa(mina, 'casual-create').click();
await qa(mina, 'casual-enter').waitFor();
const code = await qa(mina, 'created-code').textContent();
await qa(mina, 'casual-enter').click();
await qa(mina, 'empty-seat').first().click();
await mina.locator('[role="dialog"] button[type="submit"], [role="dialog"] .hud-primary').first().click();
await seats(mina).first().waitFor();
await ole.goto(`${BASE}/room/${code}`);
await qa(ole, 'quick-seat').first().tap();
await mina.locator('[data-qa="seat"]:not(.is-hero)').first().click();
await shows(qa(mina, 'player-window'), 'a tap on the stool opens the window');
await settle(mina, 700);
await shot(mina, `${tag}/1-window-new`);
check((await qa(mina, 'player-window').locator('.pw-name').textContent()) === ole.who, 'with the name of the other one');
await qa(mina, 'friend-add').click();
await shows(qa(mina, 'friend-withdraw'), 'the green button asks');
await shows(qa(ole, 'notice-request'), 'the other one is asked at the table');
await settle(ole, 400);
await shot(ole, `${tag}/2-request-phone`);
await qa(ole, 'notice-yes').tap();
await shows(mina.getByText('Ihr seid befreundet'), 'the open window says that they are friends');
await mina.keyboard.press('Escape');
await settle(mina, 200);
check((await qa(mina, 'player-window').count()) === 0, 'Escape closes the window');
const other = mina.locator('[data-qa="seat"]:not(.is-hero)').first();
await other.click();
await settle(mina, 400);
await mina.mouse.click(700, 420);
await settle(mina, 200);
check((await qa(mina, 'player-window').count()) === 0, 'a click beside it closes it too');
await other.click();
await settle(mina, 400);
await other.click();
await settle(mina, 200);
check((await qa(mina, 'player-window').count()) === 0, 'and so does a second click on the stool');

// ---- one plays, the other one looks on and takes a free seat ----
await Promise.all([mina.goto(`${BASE}/`), ole.goto(`${BASE}/`)]);
await settle(mina, 900);
await qa(mina, 'mode-casual').click();
await qa(mina, 'casual-create-open').click();
await qa(mina, 'casual-create').click();
await qa(mina, 'casual-enter').click();
await qa(mina, 'empty-seat').first().click();
await mina.locator('[role="dialog"] button[type="submit"], [role="dialog"] .hud-primary').first().click();
await seats(mina).first().waitFor();
// On a short phone the round they both left is the one line there is room for.
check(await qa(ole, 'today-watch').waitFor({ state: 'attached', timeout: 9000 }).then(() => true, () => false), 'the first page of the lobby offers to look on');
await shot(ole, `${tag}/3a-lobby-watch-phone`);
await qa(ole, 'friends-open').tap();
await shows(qa(ole, 'row-watch'), 'and so does the list of friends');
await shot(ole, `${tag}/3b-row-watch-phone`);
await qa(ole, 'row-watch').tap();
await ole.waitForURL(/\/room\/CLUB-/, { timeout: 9000 }).catch(() => {});
check(ole.url() === mina.url(), 'it leads to the table of the friend');
await shows(qa(ole, 'quick-seat'), 'where a free seat is offered');
await settle(ole, 1200);
check((await seats(mina).count()) === 1, 'and nobody sits down by themselves');
await shot(ole, `${tag}/3c-watching-phone`);
await qa(ole, 'quick-seat').tap();
await ole.locator('[data-qa="seat"].is-hero, .kyoto-hero-anchor [data-qa="seat"]').first().waitFor({ timeout: 9000 }).catch(() => {});
await settle(mina, 600);
check((await seats(mina).count()) === 2, 'one tap later both play');

// ---- one plays Competitive, the other one looks on and gets no chair ----
await Promise.all([mina.goto(`${BASE}/`), ole.goto(`${BASE}/`)]);
await settle(mina, 900);
await qa(mina, 'mode-competitive').click();
await qa(mina, 'competitive-start').click();
await mina.waitForURL(/\/room\/COMP-/);
const ranked = mina.url();
await seats(mina).first().waitFor();
await qa(ole, 'friends-open').tap();
await shows(ole.getByText('Spielt Competitive'), 'the list says that the friend plays Competitive');
await qa(ole, 'row-watch').tap();
await ole.waitForURL(/\/room\/COMP-/, { timeout: 9000 }).catch(() => {});
check(ole.url() === ranked, 'and leads to that table');
await shows(qa(ole, 'competitive-watch'), 'where one is told how to play oneself');
await shows(ole.locator('[data-qa="seat"]', { hasText: mina.who }), 'the friend sits there');
await settle(ole, 1200);
check((await qa(ole, 'empty-seat').count()) + (await qa(ole, 'quick-seat').count()) === 0, 'and no chair is offered');
await shot(ole, `${tag}/3d-watching-competitive-phone`);
await mina.locator('[data-hud="ledger"], [data-qa="ledger"], [aria-label="Abrechnung öffnen"]').first().click();
await mina.getByRole('button', { name: /Platz verlassen|Tisch verlassen/ }).first().click();
await qa(mina, 'competitive-leave').click();
await qa(mina, 'competitive-summary').waitFor();
await settle(mina, 3500);
await qa(mina, 'summary-continue').click();
await mina.goto(ranked);
await shows(qa(mina, 'competitive-watch'), 'whoever has left can look on as well');
await settle(mina, 1500);
check(mina.url() === ranked, 'and stays');

// ---- back in the lobby: invited, followed to the table, seated ----
await Promise.all([mina.goto(`${BASE}/`), ole.goto(`${BASE}/`)]);
await settle(mina, 900);
await qa(mina, 'friends-open').click();
await shows(qa(mina, 'row-invite'), 'the friend is online in the list');
await qa(mina, 'row-invite').click();
await shows(qa(ole, 'notice-invite'), 'the invitation arrives in the lobby');
await qa(ole, 'notice-yes').tap();
await shows(qa(ole, 'party'), 'yes leads to the party');
await shows(mina.locator('.party-seat:not(.is-asked) .party-name', { hasText: ole.who }), 'the leader sees who is in');
await settle(mina, 500);
await shot(mina, `${tag}/3-party`);
await shot(ole, `${tag}/4-party-phone`);
await qa(mina, 'party-play').click();
await mina.waitForURL(/\/room\/CLUB-/);
await ole.waitForURL(/\/room\/CLUB-/, { timeout: 15_000 }).catch(() => {});
check(ole.url() === mina.url(), 'the party follows to the same table');
await shows(ole.locator('[data-qa="seat"].is-hero, .kyoto-hero-anchor [data-qa="seat"]'), 'and sits down by itself');
// The one who sits down sees it first, the leader a moment later.
await seats(mina).nth(1).waitFor({ timeout: 12_000 }).catch(() => {});
const together = await seats(mina).allTextContents();
check(together.length === 2, `two people at the table (${together.join(', ')})`);

// ---- simulated players, asked from the season table ----
await mina.goto(`${BASE}/`);
await settle(mina, 900);
await ole.goto(`${BASE}/`);
await qa(mina, 'friends-open').click();
await qa(mina, 'party-leave').click();
const vite = await createServer({ configFile: false, server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' });
const { presenceOf } = await vite.ssrLoadModule('/party/social/persona.ts');
const { SEASON_CAST } = await vite.ssrLoadModule('/shared/competitive/seasonField.ts');
await vite.close();
const [free, atTables] = ['online', 'table'].map((where) => SEASON_CAST.filter((n) => presenceOf(n, Date.now()) === where));
console.log(`     ${free.length} of ${SEASON_CAST.length} are free right now, ${atTables.length} play`);
// Late at night hardly anybody is: then others are asked as well.
const around = [...new Set([...free.slice(0, 9), ...atTables, ...SEASON_CAST])];
const asking = Date.now();
await mina.evaluate(async (wanted) => {
  for (const season of wanted) await fetch('/api/social/friends/request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: { season } }) });
}, around.slice(0, 19));
check((await socialState(mina)).asked.length > 0, 'simulated players are asked like everybody else');
// An answer takes minutes, or until they are around again (persona.ts). What they answer stays; only the waiting is skipped, in the local database.
const sql = `UPDATE friends SET answer_ms = ${Date.now()} WHERE sim_name IS NOT NULL AND answer_ms IS NOT NULL AND since_ms >= ${asking}`;
const forward = spawnSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'd1', 'execute', 'LEDGER_DB', '--local', '--config', 'wrangler.local.jsonc', '--command', sql], { env: { ...process.env, WRANGLER_SEND_METRICS: 'false' }, encoding: 'utf8' });
check(forward.status === 0, `their answers come now ${forward.status ? forward.stderr : ''}`);
let sims = [];
for (const end = Date.now() + 15_000; Date.now() < end && !sims.length; await mina.waitForTimeout(500)) {
  sims = (await socialState(mina)).friends.filter((f) => f.name !== ole.who);
}
const later = await socialState(mina);
console.log(`     friends ${JSON.stringify(sims.map((f) => [f.name, f.presence]))}, no answer yet from ${later.asked.length}`);
check(sims.length > 0, 'somebody said yes');
await mina.goto(`${BASE}/`); // the hub knows nothing of the skipped waiting: the page asks for the list again
await settle(mina, 900);
await qa(mina, 'friends-open').click();
await qa(mina, 'friend-row').first().waitFor();
await settle(mina, 300);
await shot(mina, `${tag}/5-friends`);
// Asked anew: the other checks play on the same server, and a private table there may have fetched somebody meanwhile.
const playing = (await socialState(mina)).friends.find((f) => f.name !== ole.who && f.plays === 'open');
if (playing) {
  await mina.locator('[data-qa="friend-row"]').filter({ has: mina.getByText(playing.name, { exact: true }) }).locator('[data-qa="row-watch"]').click();
  await mina.waitForURL(/\/room\/CASUAL-/).catch(() => {});
  await shows(mina.locator('[data-qa="seat"]', { hasText: playing.name }), `${playing.name} sits at the round one looks on at`);
  await settle(mina, 1500);
  await shot(mina, `${tag}/5b-watching`);
  // At a full table the chair comes free when the hand is over: five who think up to 5 s a move need more than a minute for a long one.
  await qa(mina, 'casual-play').click();
  await shows(mina.locator('[data-qa="seat"].is-hero, .kyoto-hero-anchor [data-qa="seat"]'), 'and there is a seat beside them', 180_000);
  check((await mina.locator('[data-qa="seat"]', { hasText: playing.name }).count()) === 1, 'without taking theirs');
  await mina.goto(`${BASE}/`);
  await settle(mina, 900);
  await qa(mina, 'friends-open').click();
} else console.log('     nobody of them plays right now');
// Asked anew: while one looked on, somebody may have sat down in a round or gone home.
const rival = (await socialState(mina)).friends.find((f) => f.name !== ole.who && f.presence === 'online' && !f.busy);
if (rival) {
  await mina.locator('[data-qa="friend-row"]').filter({ has: mina.getByText(rival.name, { exact: true }) }).locator('[data-qa="row-duel"]').click();
  await shows(mina.getByText('Herausforderung'), `${rival.name} is challenged`);
  const came = await mina.waitForURL(/\/room\/CLUB-/, { timeout: 45_000 }).then(() => true, () => false);
  console.log(`     ${rival.name} ${came ? 'accepted' : 'did not'}`);
  if (came) {
    await shows(mina.locator('[data-qa="seat"]:not(.is-hero)', { hasText: rival.name }), `${rival.name} sits at the table for two`, 25_000);
    await settle(mina, 3000);
    await shot(mina, `${tag}/6-duel`);
  } else await shot(mina, `${tag}/6-refused`);
} else console.log('     nobody of them is online right now');

await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall friend checks passed');
process.exit(fails.length ? 1 : 0);
