/**
 * Accounts end to end against `npm run dev` and its stand-in for the providers (scripts/qa/oauth-mock.mjs on :9999). Two devices of one person, guest migration, name sync, Discord link,
 * refused consent, sign-out, delete. Never runs against production.
 *   node scripts/qa/account-flow.mjs [tag]
 */
import { launch, BASE, settle, shot } from './harness.mjs';
import { someone } from './local-account.mjs';

const tag = process.argv[2] ?? 'accounts';
const MOCK = process.env.QA_OAUTH_MOCK ?? 'http://localhost:9999';
/** Both devices belong to this person. */
const PERSON = someone();
const fails = [];
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) fails.push(what);
};

const browser = await launch();
async function device(w, h, mockUser, guest) {
  const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: w < 900, isMobile: w < 900 });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${MOCK}/set?user=${mockUser}`);
  await page.goto(`${BASE}/`);
  if (guest) {
    await page.evaluate((g) => {
      localStorage.setItem('pokerclub:name', g.name);
      localStorage.setItem('pokerclub:loadout', JSON.stringify(g.loadout));
    }, guest);
    await page.reload();
  }
  await settle(page, 1200);
  return { page, context, errors, setUser: async (u) => { await page.goto(`${MOCK}/set?user=${u}`); await page.goto(`${BASE}/`); await settle(page, 800); } };
}
const tap = (page, sel) => page.locator(sel).first().click();
const sheetStatus = (page) => page.locator('[data-qa="account-sheet"]').getAttribute('data-status');
const ls = (page, key) => page.evaluate((k) => localStorage.getItem(k), key);
const me = (page) => page.evaluate(() => fetch('/api/account/me').then((r) => r.json()));

// Device A: a guest with a name and an equipped card back signs in with Google for the first time.
const A = await device(1440, 900, PERSON, { name: 'Tischkönig', loadout: { deck: 'deck_indigo_wave', frame: 'frame_bamboo' } });
check((await A.page.locator('[data-qa="account"]').textContent()) === 'Anmelden', 'guest sees "Anmelden" beside the name');
await tap(A.page, '[data-qa="account"]');
await settle(A.page, 600);
check((await sheetStatus(A.page)) === 'guest', 'account sheet opens as guest');
await shot(A.page, `${tag}/1440x900-1-guest`);
await tap(A.page, '[data-qa="signin-google"]');
await A.page.waitForURL(`${BASE}/`);
await settle(A.page, 1200);
check((await sheetStatus(A.page)) === 'signed-in', 'back from Google: signed in, sheet shown');
check((await A.page.locator('[data-qa="account-line"]').textContent())?.startsWith('Konto angelegt') ?? false, 'result line "Konto angelegt"');
check((await A.page.locator('.lc-sheet-title').textContent()) === 'Tischkönig', 'account took the guest name, not the Google name');
check(!A.page.url().includes('konto='), 'result parameter removed from the address');
let acc = (await me(A.page)).account;
check(acc?.loadout?.deck === 'deck_indigo_wave' && acc?.loadout?.frame === 'frame_bamboo', 'account took the guest loadout');
await shot(A.page, `${tag}/1440x900-2-signed-in`);

// Device B (phone): fresh browser, other guest data, same Google person.
const B = await device(393, 852, PERSON, { name: 'Handy', loadout: { deck: 'deck_washi_minimal' } });
await tap(B.page, '[data-qa="account"]');
await settle(B.page, 600);
await shot(B.page, `${tag}/393x852-1-guest`);
await tap(B.page, '[data-qa="signin-google"]');
await B.page.waitForURL(`${BASE}/`);
await settle(B.page, 1200);
check((await B.page.locator('[data-qa="account-line"]').textContent())?.startsWith('Angemeldet') ?? false, 'phone: "Angemeldet"');
check((await B.page.locator('.lc-sheet-title').textContent()) === 'Tischkönig', 'phone shows the account name');
check(JSON.parse((await ls(B.page, 'pokerclub:loadout')) ?? '{}').deck === 'deck_indigo_wave', 'phone now wears the account card back');
check((await ls(B.page, 'pokerclub:name')) === 'Tischkönig', 'phone stores the account name for the table');
await shot(B.page, `${tag}/393x852-2-signed-in`);

// Rename on the phone, see it on the desktop.
await tap(B.page, '[data-qa="name"]');
await B.page.locator('[data-qa="name-edit"]').fill('Kyoto Luis');
await B.page.keyboard.press('Enter');
await settle(B.page, 1000);
await A.page.reload();
await settle(A.page, 1200);
check((await A.page.locator('[data-qa="name"]').textContent()) === 'Kyoto Luis', 'rename on the phone reaches the desktop');

// Equip in the Atelier on the desktop: written to the account, the phone picks it up.
await tap(A.page, '[data-qa="mode-shop"]');
await settle(A.page, 800);
await A.page.locator('[data-qa="equip-deck-deck_kintsugi"]').first().scrollIntoViewIfNeeded();
await tap(A.page, '[data-qa="equip-deck-deck_kintsugi"]');
await tap(A.page, '[data-qa="tryon-wear"]'); // the compartment opens the try-on; wearing closes it
await settle(A.page, 1500);
acc = (await me(A.page)).account;
check(acc?.loadout?.deck === 'deck_kintsugi', `equip in the Atelier is written to the account (${acc?.loadout?.deck})`);
await B.page.reload();
await settle(B.page, 1200);
check(JSON.parse((await ls(B.page, 'pokerclub:loadout')) ?? '{}').deck === 'deck_kintsugi', 'phone picks up the new card back on its next visit');

// The server is away while the phone opens the page and renames itself: nothing is lost, it arrives later.
await B.page.route('**/api/account/**', (route) => route.abort());
await B.page.reload();
await settle(B.page, 1200);
await tap(B.page, '[data-qa="account"]');
await settle(B.page, 500);
check((await sheetStatus(B.page)) === 'unreachable', 'server away: the sheet says so instead of "no accounts"');
await shot(B.page, `${tag}/393x852-3-unreachable`);
await tap(B.page, '[data-qa="name"]');
await B.page.locator('[data-qa="name-edit"]').fill('Ohne Netz');
await B.page.keyboard.press('Enter');
await B.page.unroute('**/api/account/**');
await B.page.waitForFunction(() => document.querySelector('[data-qa="account-sheet"]')?.getAttribute('data-status') === 'signed-in', null, { timeout: 15000 }).catch(() => {});
await settle(B.page, 800);
check((await me(B.page)).account?.name === 'Ohne Netz', 'the name chosen meanwhile reaches the account');
check((await B.page.locator('[data-qa="name"]').textContent()) === 'Ohne Netz', 'and stays on the phone');
await tap(B.page, '[data-qa="name"]');
await B.page.locator('[data-qa="name-edit"]').fill('Kyoto Luis');
await B.page.keyboard.press('Enter');
await settle(B.page, 800);

// Desktop connects Discord as a second way in.
await A.setUser(PERSON);
await tap(A.page, '[data-qa="account"]');
await settle(A.page, 500);
await tap(A.page, '[data-qa="link-discord"]');
await A.page.waitForURL(`${BASE}/`);
await settle(A.page, 1200);
check((await A.page.locator('[data-qa="account-line"]').textContent())?.startsWith('Verbunden') ?? false, 'Discord connected');
check(((await me(A.page)).account?.logins ?? []).join() === 'discord,google', 'account has both logins');

// A CSRF attempt from another origin is refused.
const csrf = await A.page.evaluate(() => fetch('/api/account/me', { method: 'DELETE', headers: { 'Content-Type': 'text/plain' }, body: '{}' }).then((r) => r.status));
check(csrf === 415, `plain form post refused (${csrf})`);

// Sign out on the desktop: not while the server is away, then guest again; the phone stays signed in.
await A.page.route('**/api/account/logout', (route) => route.abort());
await tap(A.page, '[data-qa="signout"]');
await settle(A.page, 500);
check((await sheetStatus(A.page)) === 'signed-in' && ((await A.page.locator('[data-qa="account-line"]').textContent()) ?? '').startsWith('Der Server antwortet nicht'), 'a failed sign-out says so and stays signed in');
await A.page.unroute('**/api/account/logout');
await tap(A.page, '[data-qa="signout"]');
await settle(A.page, 800);
check((await sheetStatus(A.page)) === 'guest', 'signed out: guest sheet');
check((await me(B.page)).account?.name === 'Kyoto Luis', 'phone still signed in');

// Refused consent.
await A.setUser('deny');
await tap(A.page, '[data-qa="account"]');
await settle(A.page, 500);
await tap(A.page, '[data-qa="signin-google"]');
await A.page.waitForURL(`${BASE}/`);
await settle(A.page, 1000);
check((await A.page.locator('[data-qa="account-line"]').textContent())?.startsWith('Anmeldung abgebrochen') ?? false, 'refused consent: guest, calm line');

// Delete from the phone.
await tap(B.page, '[data-qa="account"]');
await settle(B.page, 500);
await tap(B.page, '[data-qa="delete"]');
await shot(B.page, `${tag}/393x852-3-delete-confirm`);
await tap(B.page, '[data-qa="delete-confirm"]');
await settle(B.page, 1000);
check((await sheetStatus(B.page)) === 'guest', 'deleted: phone is a guest');
check((await me(B.page)).account === null, 'no session after delete');

for (const [n, d] of [['desktop', A], ['phone', B]]) {
  const errs = d.errors.filter((e) => !/Failed to load resource.*(401|404|415|ERR_FAILED)/.test(e));
  check(errs.length === 0, `${n}: no console errors ${errs.slice(0, 3).join(' | ')}`);
}
await browser.close();
console.log(fails.length ? `${fails.length} FAILED` : 'all ok');
process.exit(fails.length ? 1 : 0);
