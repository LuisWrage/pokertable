/**
 * The pages of the iOS app in a browser, against `npm run dev`: signing in, the session in the keychain, tickets for the
 * sockets, links, sharing and a table with a player on the website. The native side is made up here (scripts/ios/ has the
 * real one), and a small go-between gives the requests the origin the app has on an iPhone.
 *   node scripts/qa/app-local.mjs [tag]
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { BASE, launch, settle, shot } from './harness.mjs';
import { someone } from './local-account.mjs';

const tag = process.argv[2] ?? 'app-local';
const MOCK = process.env.QA_OAUTH_MOCK ?? 'http://localhost:9999';
const SERVER = new URL(process.env.QA_WORKER ?? 'http://localhost:8787');
const APP_ORIGIN = 'capacitor://localhost';
const fails = [];
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) fails.push(what);
};

// ---- the go-between: requests of the pages arrive at the server as those of the app ----
let pages;
/** What the sockets said about themselves, and whether a cookie ever came along. */
const seen = { sockets: [], cookies: 0 };
/** The answers of the server to the sockets that are open: `mute` leaves the line standing but dead. */
const lines = [];
/** No way to the server, as on a phone without a network. */
let offline = false;
const asApp = ({ url, method, headers }) => {
  const own = headers.origin === pages;
  if (own && headers.cookie) seen.cookies += 1;
  return { host: SERVER.hostname, port: SERVER.port, path: url, method, headers: { ...headers, ...(own ? { origin: APP_ORIGIN } : {}) } };
};
const between = http.createServer((req, res) => {
  if (offline) return void res.destroy();
  const forward = http.request(asApp(req), (answer) => {
    const headers = { ...answer.headers };
    if (headers['access-control-allow-origin'] === APP_ORIGIN) headers['access-control-allow-origin'] = pages;
    res.writeHead(answer.statusCode, headers);
    answer.pipe(res);
  });
  forward.on('error', () => res.destroy());
  req.pipe(forward);
});
between.on('upgrade', (req, socket, early) => {
  if (offline) return void socket.destroy();
  seen.sockets.push(req.url);
  const forward = http.request(asApp(req));
  const head = (answer) => `HTTP/1.1 ${answer.statusCode} ${answer.statusMessage}\r\n${answer.rawHeaders.reduce((all, part, i) => all + part + (i % 2 ? '\r\n' : ': '), '')}\r\n`;
  forward.on('upgrade', (answer, server, first) => {
    socket.write(head(answer));
    if (first.length) socket.write(first);
    server.pipe(socket).pipe(server);
    lines.push({ path: req.url, mute: () => { server.unpipe(socket); server.resume(); }, cut: () => socket.destroy() });
    for (const [one, other] of [[server, socket], [socket, server]]) one.on('error', () => other.destroy());
  });
  forward.on('response', (answer) => { socket.write(head(answer)); answer.pipe(socket); });
  forward.on('error', () => socket.destroy());
  forward.end(early);
});
await new Promise((ready) => between.listen(0, 'localhost', ready));

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pokertable-app-'));
process.env.APP_SERVER = `http://localhost:${between.address().port}`;
await build({ mode: 'ios', logLevel: 'error', build: { outDir: folder, emptyOutDir: true } });
const site = await preview({ mode: 'ios', logLevel: 'error', preview: { port: 4185, proxy: {} }, build: { outDir: folder } });
pages = site.resolvedUrls.local[0].replace(/\/$/, '');

// ---- the native side ----
const browser = await launch();
const native = { keychain: new Map(), calls: [], cancels: false, user: someone() };

/** The system's own window for a sign-in: a browser that shares nothing with the app. */
async function systemWindow(url) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(`${MOCK}/set?user=${native.user}`);
    const back = page.waitForResponse((r) => r.headers().location?.startsWith('pokerclub://'), { timeout: 10_000 });
    await page.goto(url).catch(() => {});
    return (await back).headers().location;
  } finally {
    await context.close();
  }
}
const answers = {
  'PokerClub.getSecret': ({ key }) => ({ value: native.keychain.get(key) ?? null }),
  'PokerClub.setSecret': ({ key, value }) => void (value === null ? native.keychain.delete(key) : native.keychain.set(key, value)),
  'PokerClub.webSignIn': async ({ url }) => (native.cancels ? { refused: 'CANCELLED' } : { url: await systemWindow(url) }),
  'PokerClub.features': () => ({ apple: false, push: false, links: false, sandbox: true }),
};
const METHODS = {
  PokerClub: ['getSecret', 'setSecret', 'webSignIn', 'appleSignIn', 'keepAwake', 'uncover', 'pictureFile', 'features'],
  App: [], PushNotifications: [], Haptics: ['impact', 'notification', 'selectionStart', 'selectionChanged'], Share: ['share'],
};

async function startApp() {
  const context = await browser.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true });
  await context.exposeFunction('nativeCall', async (plugin, method, options) => {
    native.calls.push({ call: `${plugin}.${method}`, options });
    return (await answers[`${plugin}.${method}`]?.(options)) ?? {};
  });
  await context.addInitScript((methods) => {
    const listeners = {};
    /** Where every word and picture of the screen stands. */
    window.places = () => [...document.querySelectorAll('#root img, #root button, #root span')].map((el) => {
      const b = el.getBoundingClientRect();
      return [el.tagName, el.textContent, ...[b.x, b.y, b.width, b.height].map(Math.round)].join(' ');
    });
    window.webkit = { messageHandlers: { bridge: {} } };
    window.Capacitor = {
      PluginHeaders: Object.entries(methods).map(([name, own]) => ({
        name, methods: [...own.map((m) => ({ name: m, rtype: 'promise' })), { name: 'addListener' }, { name: 'removeListener', rtype: 'promise' }],
      })),
      nativePromise: async (plugin, method, options) => {
        if (method === 'uncover') window.uncoveredAt = window.places();
        const answer = await window.nativeCall(plugin, method, options ?? {});
        if (answer.refused) throw Object.assign(new Error('refused'), { code: answer.refused });
        return answer;
      },
      nativeCallback: (plugin, method, { eventName }, tell) => {
        (listeners[`${plugin}.${eventName}`] ??= []).push(tell);
        return `${plugin}.${eventName}`;
      },
    };
    window.nativeEvent = (name, data) => (listeners[name] ?? []).forEach((tell) => tell(data));
    localStorage.getItem('pokerclub:recent-rooms') ?? localStorage.setItem('pokerclub:recent-rooms', JSON.stringify([{ code: 'CLUB-QAQAQ', label: 'x', at: 1 }]));
    localStorage.getItem('pokerclub:name') ?? localStorage.setItem('pokerclub:name', 'Handy');
  }, METHODS);
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (e) => check(false, `page error in the app: ${e.message}`));
  page.on('console', (m) => { if (/Content Security Policy|CORS/.test(m.text())) check(false, `the browser complains: ${m.text().slice(0, 200)}`); });
  await page.goto(`${pages}/`);
  await settle(page, 800);
  return page;
}
const qa = (page, name) => page.locator(`[data-qa="${name}"]`);
const shows = async (locator, what, timeout = 10_000) => check(await locator.first().waitFor({ timeout }).then(() => true, () => false), what);
const openLink = (page, url) => page.evaluate((u) => window.nativeEvent('App.appUrlOpen', { url: u }), url);
const lastSocket = (what) => seen.sockets.filter((s) => s.includes(what)).at(-1) ?? '';
const press = (page, name) => page.getByRole('button', { name, exact: true }).first().click();

// ---- a start without a network ----
offline = true;
let app = await startApp();
await shows(qa(app, 'lobby'), 'without a network the lobby opens');
await app.goto(`${pages}/room/CLUB-QAZZZ`);
await shows(app.getByText('Der Tisch antwortet noch nicht …'), 'a table says that it does not answer', 20_000);
offline = false;
await shows(qa(app, 'mobile-room'), 'and opens by itself once the network is back', 20_000);
await app.context().close();

// ---- a guest opens a table, somebody on the website joins ----
app = await startApp();
await shows(qa(app, 'lobby'), 'the lobby of the app opens');
await app.waitForFunction(() => window.uncoveredAt, null, { timeout: 5000 }).catch(() => undefined);
await settle(app, 1500);
const moved = await app.evaluate(() => {
  const now = window.places();
  return window.uncoveredAt ? [...now.filter((p) => !window.uncoveredAt.includes(p)), ...window.uncoveredAt.filter((p) => !now.includes(p))] : ['the logo never left'];
});
check(moved.length === 0, `the logo of the start leaves a finished lobby, nothing moves afterwards ${moved.slice(0, 4).join(' | ')}`);
await press(app, 'Tisch erstellen');
await app.getByRole('radio', { name: '10/20' }).click();
await press(app, 'Tisch eröffnen');
await press(app, 'Link teilen');
await settle(app, 300);
const shared = native.calls.find((c) => c.call === 'Share.share')?.options.url ?? '';
await press(app, 'Tisch betreten');
await shows(qa(app, 'mobile-room'), 'the guest is at a table');
const code = /\/room\/([A-Z0-9-]+)/.exec(app.url())[1];
check(shared === `${process.env.APP_SERVER}/room/${code}`, `the shared link is the address of the site (${shared})`);
await qa(app, 'quick-seat').click();
await shows(app.locator('[data-qa="seat"].is-hero, [data-qa="hero-seat"]').or(app.getByText('Handy', { exact: true })), 'and sits down');
check(!lastSocket(code).includes('_ticket'), 'a guest brings no ticket');
check(native.calls.some((c) => c.call === 'PokerClub.keepAwake' && c.options.on), 'the screen stays on at the table');
check(native.calls.some((c) => c.call === 'Haptics.selectionChanged'), 'the choices in the lobby are felt');

const web = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
await web.addInitScript(() => localStorage.setItem('pokerclub:name', 'Web'));
await web.goto(`${BASE}/room/${code}`);
await web.locator('[data-qa="empty-seat"]:visible').first().click();
await press(web, 'Platz nehmen');
await shows(app.locator('[data-qa="seat"]', { hasText: 'Web' }), 'the app sees the player from the website sit down');
await shot(app, `${tag}/393x852-table`);
await shows(web.locator('[data-qa="seat"]', { hasText: 'Handy' }), 'and the website the one from the app');

// ---- a line that breaks, and one that dies without a word ----
const toTable = () => lines.filter((l) => l.path.includes(code));
const comesBack = async (what, before) => {
  for (const end = Date.now() + 9000; Date.now() < end && toTable().length === before; ) await settle(app, 100);
  check(toTable().length > before, what);
  await settle(web, 600);
  check((await web.locator('[data-qa="seat"]', { hasText: 'Handy' }).count()) === 1, 'and sits at the same place, once');
};
let before = toTable().length;
toTable().at(-1).cut();
await comesBack('after a broken connection the app is back', before);
before = toTable().length;
toTable().at(-1).mute();
await app.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
await comesBack('a dead line is noticed when somebody comes back to the app', before);

// ---- links ----
await openLink(app, `pokerclub://room/${code}`);
await settle(app, 300);
check((await qa(app, 'link-question').count()) === 0, 'a link to this very table changes nothing');
await openLink(app, 'pokerclub://room/CLUB-QAZZZ');
await shows(qa(app, 'link-question'), 'a link to another table asks first');
await shot(app, `${tag}/393x852-link`);
await press(app, 'Hier bleiben');
// The window fades out before it is gone.
await qa(app, 'link-question').waitFor({ state: 'detached', timeout: 2000 }).catch(() => undefined);
check(app.url().endsWith(code) && (await qa(app, 'link-question').count()) === 0, 'whoever stays, stays');
await openLink(app, 'pokerclub://room/CLUB-QAZZZ');
await press(app, 'Wechseln');
await app.waitForURL('**/room/CLUB-QAZZZ');
check(true, 'whoever goes, goes');

// ---- signing in ----
await app.goto(`${pages}/`);
await qa(app, 'account').click();
check(((await qa(app, 'privacy').getAttribute('href')) ?? '').startsWith(process.env.APP_SERVER), 'the privacy page is the one of the site');
native.cancels = true;
await qa(app, 'signin-google').click();
await shows(qa(app, 'account-line').getByText('abgebrochen'), 'a closed sign-in is told');
native.cancels = false;
await qa(app, 'signin-google').click();
await shows(qa(app, 'account-sheet').and(app.locator('[data-status="signed-in"]')), 'signed in without leaving the page');
await shot(app, `${tag}/393x852-account`);
check(native.keychain.size === 1, 'the session lies in the keychain');
const token = [...native.keychain.values()][0] ?? '-';
check(!(await app.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie]))).includes(token), 'and nowhere in the page');
check((await qa(app, 'push-switches').count()) === 0, 'no switches for notifications as long as the app cannot have any');
for (const end = Date.now() + 5000; Date.now() < end && !lastSocket('/api/social/live').includes('_ticket='); ) await settle(app, 100);
check(lastSocket('/api/social/live').includes('_ticket='), 'the line to the friends opens with a ticket');
await qa(app, 'link-discord').click();
await shows(qa(app, 'account-line').getByText('Verbunden'), 'a second way to sign in is added');

await app.context().close();
app = await startApp();
await shows(qa(app, 'account').getByText('Handy').or(qa(app, 'name').getByText('Handy')), 'opened again, the app knows its player');
await app.goto(`${pages}/room/${code}`);
await shows(qa(app, 'mobile-room'), 'the table opens for an account');
check(lastSocket(code).includes('_ticket='), 'with a ticket of its own');
check(!seen.sockets.join(' ').includes(token), 'the session itself is in no address');
await app.goto(`${pages}/`);
await qa(app, 'account').click();
await qa(app, 'signout').click();
await shows(app.locator('[data-qa="account-sheet"][data-status="guest"]'), 'signed out');
check(native.keychain.size === 0, 'and the keychain is empty');
check(seen.cookies === 0, 'no request of the app carried a cookie');

await browser.close();
await site.close();
between.closeAllConnections();
between.close();
fs.rmSync(folder, { recursive: true, force: true });
console.log(fails.length ? `${fails.length} FAILED` : 'all good');
process.exit(fails.length ? 1 : 0);
