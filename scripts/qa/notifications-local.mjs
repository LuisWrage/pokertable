/**
 * Notifications against the real site (`npm run dev`): the switches in the account register this browser, a message is shown
 * while the page does something else, and switching all of them off takes the browser from the list. The push service
 * of the browser maker is played by the test, no message leaves this computer.
 *   node scripts/qa/notifications-local.mjs [WxH]
 */
import { launch, openPage, settle, shot } from './harness.mjs';
import { signIn, someone } from './local-account.mjs';

const APP = process.env.QA_BASE ?? 'http://localhost:5173';
const [w, h] = (process.argv[2] ?? '393x852').split('x').map(Number);
let failed = 0;
const check = (ok, what) => {
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
};
const cookie = await signIn(process.env.QA_WORKER ?? 'http://localhost:8787', someone());
const browser = await launch();
const page = await openPage(browser, { w, h, floppy: 'off' });
const [name, value] = cookie.split(/=(.*)/);
await page.context().addCookies([{ name, value, url: APP }]);
await page.context().grantPermissions(['notifications'], { origin: APP });
await page.addInitScript(() => {
  const url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  let sub = null;
  // A browser without a window refuses every notification before anybody is asked.
  Object.defineProperty(Notification, 'permission', { get: () => 'granted' });
  Notification.requestPermission = async () => 'granted';
  PushManager.prototype.getSubscription = async () => sub;
  PushManager.prototype.subscribe = async () => {
    const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const keys = { p256dh: url(await crypto.subtle.exportKey('raw', pair.publicKey)), auth: url(crypto.getRandomValues(new Uint8Array(16))) };
    const endpoint = `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`;
    return (sub = { endpoint, toJSON: () => ({ endpoint, keys }), unsubscribe: async () => ((sub = null), true) });
  };
});
const calls = [];
page.on('response', (r) => {
  if (r.url().endsWith('/api/push')) calls.push(`${r.request().method()} ${r.status()}`);
});
await page.goto(APP);
await page.locator('.lc-account-link').first().click();
const box = page.locator('[data-qa="push-switches"]');
await box.scrollIntoViewIfNeeded();
await settle(page, 600);
await shot(page, `notifications/off-${w}x${h}`);
const invites = box.getByRole('switch', { name: 'Einladungen' });
await invites.click();
await page.waitForFunction(() => localStorage.getItem('pokerclub:push'));
check(calls.join() === 'GET 200,PUT 200', `the server keeps this browser: ${calls.join(', ')}`);
await box.getByRole('switch', { name: 'Pokerabende' }).click();
await settle(page, 500);
await shot(page, `notifications/on-${w}x${h}`);

const cdp = await page.context().newCDPSession(page);
const registered = new Promise((done) => cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => registrations[0] && done(registrations[0].registrationId)));
await cdp.send('ServiceWorker.enable');
// The same browser cannot show one either: the worker writes down what it wanted to show.
const worker = page.context().serviceWorkers()[0];
await worker.evaluate(() => {
  self.shown = [];
  self.registration.showNotification = async (title, { body, data }) => void self.shown.push(`${title}: ${body} ${data.path}`);
});
const data = JSON.stringify({ title: 'Mara lädt dich ein', body: 'Komm an den Tisch.', path: '/room/CLUB-ABC23', tag: 'invite' });
await cdp.send('ServiceWorker.deliverPushMessage', { origin: APP, registrationId: await registered, data });
await settle(page, 300);
const shown = await worker.evaluate(() => self.shown[0]);
check(shown === 'Mara lädt dich ein: Komm an den Tisch. /room/CLUB-ABC23', `the message is shown: ${shown}`);

await invites.click();
await box.getByRole('switch', { name: 'Pokerabende' }).click();
await page.waitForFunction(() => !localStorage.getItem('pokerclub:push'));
check(calls.at(-1) === 'DELETE 200', `the last switch takes it from the list: ${calls.at(-1)}`);
await browser.close();
process.exit(failed ? 1 : 0);
