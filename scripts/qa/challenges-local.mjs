/**
 * Challenges and the account rule end to end against `npm run dev`: two accounts and a guest play at a public table, one
 * of them in the real page; then the lobby shows what was counted, and Competitive opens for the account only.
 *   NO_PROXY=localhost node scripts/qa/challenges-local.mjs [tag]
 */
import { launch, BASE, settle, shot } from './harness.mjs';

const tag = process.argv[2] ?? 'challenges-local';
const MOCK = process.env.QA_OAUTH_MOCK ?? 'http://localhost:9999';
/** At least so many hands, and as many more as Mina needs for her first win. */
const HANDS = 4;
const fails = [];
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) fails.push(what);
};
/** Letters only: the stand-in knows no other names. A fresh person every run. */
const person = (first) => first + Array.from({ length: 8 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');

const browser = await launch();
async function device(name, account) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await context.addInitScript((n) => localStorage.getItem('pokerclub:name') ?? localStorage.setItem('pokerclub:name', n), name);
  const page = await context.newPage();
  page.wire = [];
  page.on('pageerror', (e) => check(false, `${name}: page error ${e.message}`));
  page.on('websocket', (ws) => ws.on('framereceived', (f) => String(f.payload) !== 'pong' && page.wire.push(JSON.parse(String(f.payload)))));
  if (account) {
    await page.goto(`${MOCK}/set?user=${person(name)}`);
    await page.goto(`${BASE}/`);
    await page.locator('[data-qa="account"]').click();
    await page.locator('[data-qa="signin-google"]').click();
    await page.waitForURL(`${BASE}/`);
  } else await page.goto(`${BASE}/`);
  await settle(page, 1200);
  return page;
}
const progress = (page) => page.evaluate(() => fetch('/api/challenges').then(async (r) => ({ status: r.status, ...(await r.json()) })));

/** A player without a page around it: joins, then checks and calls everything down. */
const joinByWire = (page, room, name) => page.evaluate(([code, who]) => new Promise((resolve, reject) => {
  const ws = new WebSocket(`${location.origin.replace('http', 'ws')}/parties/main/${code}`);
  window.qa = { ws, errors: [], steps: [] };
  let me = null;
  let askedIn = null;
  setTimeout(() => reject(new Error(`${who} did not sit down: ${window.qa.errors}`)), 15_000);
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === 'session:auth') { me = m.playerId; resolve(); }
    if (m.type === 'error') window.qa.errors.push(m.code);
    if (m.type === 'challenge:steps') window.qa.steps.push(...m.steps);
    if (m.type !== 'state:sync') return;
    const s = m.state;
    const seat = s.seats.find((x) => x?.playerId === me);
    // Guests of the table go all-in now and then: who lost everything buys in again, or the table runs out of players.
    if (seat && seat.stack === 0 && !seat.hasCards && askedIn !== s.handId) {
      askedIn = s.handId;
      ws.send(JSON.stringify({ type: 'game:requestRebuy', amount: s.config.startingStack }));
    }
    if (!seat || s.activeSeatIndex !== seat.seatIndex) return;
    ws.send(JSON.stringify({ type: 'game:action', handId: s.handId, actionSeq: s.actionSeq, action: seat.currentBet >= s.currentHighBet ? 'check' : 'call' }));
  };
  ws.onopen = () => ws.send(JSON.stringify({ type: 'seat:join', seatIndex: 0, name: who }));
}), [room, name]);

const [mina, ole, pia] = await Promise.all([device('Mina', true), device('Ole', true), device('Pia', false)]);
const first = await progress(mina);
check(first.status === 200 && first.rp === 0 && first.day.count === 0, 'a new account starts at 0 RP');
check((await progress(pia)).status === 401, 'a guest has no progress');

// The public table: Mina opens it in the lobby and plays in the page, the others over the wire.
await mina.locator('[data-qa="mode-casual"]').click();
await mina.locator('[data-qa="casual-create-open"]').click();
await mina.locator('[data-qa="access-public"]').click();
await mina.locator('[data-qa="casual-create"]').click();
await mina.locator('[data-qa="casual-enter"]').waitFor();
// CLUB-XXXXX-KKKKKK: the table and the key that lets friends sit down.
const [, code, key] = /^(CLUB-\w{5})-(\w{6})$/.exec(await mina.locator('[data-qa="created-code"]').textContent());
await mina.locator('[data-qa="casual-enter"]').click();
await mina.locator('[data-qa="casual-play"]').click();
await Promise.all([joinByWire(ole, `${code}?inv=${key}`, 'Ole'), joinByWire(pia, `${code}?inv=${key}`, 'Pia')]);
const state = () => mina.wire.filter((m) => m.type === 'state:sync').at(-1).state;
const hands = new Set();
const note = mina.locator('[data-qa="challenge-note"]').first();
let noteShot = false;
// The cards are dealt by chance: several hands can pass before one counts for her.
const end = Date.now() + 300_000;
while ((hands.size <= HANDS || !noteShot) && Date.now() < end) {
  const s = state();
  if (s.handId) hands.add(s.handId);
  const me = s.seats.find((x) => x?.name.startsWith('Mina'));
  if (me && s.activeSeatIndex === me.seatIndex) await mina.keyboard.press('c');
  const rebuy = mina.locator('[data-qa="casual-rebuy"]');
  if (await rebuy.isVisible()) await rebuy.click({ timeout: 2000 }).catch(() => {}); // it leaves by itself when the next hand is dealt
  if (!noteShot && (await note.isVisible())) {
    noteShot = true;
    await shot(mina, `${tag}/note`);
  }
  await mina.waitForTimeout(150);
}
check(hands.size > HANDS, `${hands.size - 1} hands played`);
const steps = mina.wire.flatMap((m) => (m.type === 'challenge:steps' ? m.steps : []));
check(noteShot, `the table says what counted (${steps.map((s) => s.name).join(', ')})`);
check((await pia.evaluate(() => window.qa.steps.length)) === 0, 'the guest is told of no challenge');

const [m, o] = await Promise.all([progress(mina), progress(ole)]);
const paid = [...steps, ...(await ole.evaluate(() => window.qa.steps))].reduce((n, s) => n + s.rp, 0);
const won = (p) => Object.values(p.season).reduce((a, b) => a + b, 0);
check(won(m) + won(o) > 0, `wins stand in the accounts (${JSON.stringify(m.season)} ${JSON.stringify(o.season)})`);
check(m.rp + o.rp === paid, `RP in the accounts are the RP the table named (${m.rp} + ${o.rp} = ${paid})`);

// The lobby shows the same numbers.
await mina.goto(`${BASE}/`);
await settle(mina, 1000);
await mina.locator('[data-qa="mode-challenges"]').click();
await settle(mina, 1000);
const shown = await progress(mina);
const pair = await mina.locator('[data-qa="line-pair"]').innerText();
check((shown.season.pair ?? 0) >= 1 ? pair.includes(`${(shown.season.pair - 1) % 5}/`) : !pair.includes('/'), `the Handbuch shows the pairs won (${pair}, ${shown.season.pair ?? 0} wins)`);
check(JSON.parse(await mina.evaluate(() => localStorage.getItem('kyoto_competitive_profile_v1'))).rp === shown.rp, `the lobby shows ${shown.rp} RP`);
await shot(mina, `${tag}/lobby`);

// Competitive: locked for the guest, in the page and on the server; open for the account.
await pia.locator('[data-qa="mode-competitive"]').click();
await settle(pia, 700);
check(await pia.locator('[data-qa="competitive-gate"]').isVisible(), 'the guest reads that an account is needed');
await shot(pia, `${tag}/guest`);
const ask = (page) => page.evaluate(() => fetch('/api/match/request', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ playerId: `qa_${Math.random().toString(36).slice(2, 12)}`, pool: 'practice', tier: 'basalt', rating: 0, preference: 'existing' }),
}).then(async (r) => ({ http: r.status, ...(await r.json()) })));
check((await ask(pia)).http === 401, 'the matchmaker holds no chair for a guest');
const held = await ask(ole);
check(held.status === 'reserved', `the account gets a chair (${held.roomCode})`);
const sit = (page, room, reservation) => page.evaluate(([where, id, name]) => new Promise((resolve) => {
  const ws = new WebSocket(`${location.origin.replace('http', 'ws')}/parties/main/${where}`);
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.type === 'session:auth') resolve('seated');
    if (msg.type === 'error') resolve(msg.code);
  };
  ws.onopen = () => ws.send(JSON.stringify({ type: 'seat:join', seatIndex: 0, name, competitive: { buyIn: 1500, strikesInLast24h: 0, currentRp: 9000 }, ...(id ? { matchReservationId: id } : {}) }));
  setTimeout(() => resolve('silence'), 8000);
}), [room, reservation, person('Gast')]);
check((await sit(pia, held.roomCode)) === 'ACCOUNT_REQUIRED', 'the table refuses a guest who knows its code');
check((await sit(pia, 'COMP-BASALT-QAQAQ')) === 'ROOM_NOT_FOUND', 'an invented Competitive code opens nothing');
check((await sit(ole, held.roomCode, held.reservationId)) === 'seated', 'the account sits down on the held chair');

// A Competitive session in the page, from the lobby to the summary. Leaving a table nobody else plays at costs nothing.
await mina.locator('[data-qa="mode-competitive"]').click();
await mina.locator('[data-qa="competitive-start"]').click();
await mina.waitForURL(/\/room\/COMP-/);
await settle(mina, 1500);
await mina.locator('[data-hud="ledger"], [data-qa="ledger"], [aria-label="Abrechnung öffnen"]').first().click();
await mina.getByRole('button', { name: /Platz verlassen|Tisch verlassen/ }).first().click();
await mina.locator('[data-qa="competitive-leave"]').click();
await mina.locator('[data-qa="competitive-summary"]').waitFor();
await settle(mina, 2500);
await shot(mina, `${tag}/summary`);
const settled = await mina.evaluate(() => JSON.parse(sessionStorage.getItem('kyoto_comp_summary')).settlement);
check(settled.account?.rpBefore === shown.rp, `the table settles with the RP of the account (${JSON.stringify(settled.account)})`);
const after = await progress(mina);
check(after.competitive.sessions === 1 && after.booked.includes(settled.id) && after.rp === settled.account.rpAfter, `the session stands in the account (${after.rp} RP)`);

// Taking the account away takes its progress away.
await ole.evaluate(() => fetch('/api/account/me', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: '{}' }));
check((await progress(ole)).status === 401, 'a deleted account has no progress left');

await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall challenge checks passed');
process.exit(fails.length ? 1 : 0);
