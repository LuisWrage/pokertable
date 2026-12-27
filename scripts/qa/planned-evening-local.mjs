/**
 * A planned evening against the real site (`npm run dev`): a guest plans it, a friend opens the link and says yes, both sit
 * on the table of that evening, the calendar gets its file, the host moves it and calls it off.
 *   node scripts/qa/planned-evening-local.mjs [WxH]
 */
import { launch, openPage, settle, shot } from './harness.mjs';

const APP = process.env.QA_BASE ?? 'http://localhost:5173';
const WORKER = process.env.QA_WORKER ?? 'http://localhost:8787';
const [w, h] = (process.argv[2] ?? '393x852').split('x').map(Number);
let failed = 0;
const check = (ok, what) => {
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
};
const browser = await launch();
const errors = [];
const visit = async (path) => {
  const page = await openPage(browser, { w, h, floppy: 'off' });
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(APP + path);
  return page;
};
const names = (page) => page.locator('[data-qa="seat"]').evaluateAll((seats) => seats.map((s) => s.textContent).join(' '));
const picture = async (page, name) => {
  await settle(page, 700);
  await shot(page, `planned-evening/${name}-${w}x${h}`);
};

const host = await visit('/');
await host.getByText('Tisch erstellen').first().click();
await host.locator('[data-qa="start-later"]').click();
await host.locator('#setup-host').fill('Luis');
const start = await host.locator('#setup-date').inputValue();
check(start.endsWith('T20:00'), `eight in the evening is offered: ${start}`);
await picture(host, 'form');
await host.getByRole('button', { name: 'Abend planen' }).click();
await host.waitForSelector('[data-qa="evening-dock"]');
const path = new URL(host.url()).pathname;
check(/^\/abend\/\w{12}$/.test(path), `its page opens: ${path}`);
check((await names(host)).includes('Luis'), 'the host sits at the table');
await picture(host, 'host');

const html = await (await fetch(WORKER + path)).text();
console.log('     the chat reads:', /og:title" content="([^"]*)/.exec(html)?.[1], '/', /og:description" content="([^"]*)/.exec(html)?.[1]);
check(/og:title" content="[^"]*Luis/.test(html), 'the link says who invites');

const friend = await visit(path);
await friend.waitForSelector('[data-qa="evening-yes"]');
await friend.locator('[data-qa="evening-yes"]').click();
await friend.locator('.evening-dock [role="alert"]').waitFor();
check(await friend.locator('[data-qa="evening-name"]').evaluate((field) => field === document.activeElement), 'a guest without a name is asked for it, and nothing is sent');
await friend.locator('[data-qa="evening-name"]').fill('Mara');
await picture(friend, 'asked');
await friend.locator('[data-qa="evening-yes"]').click();
await friend.waitForSelector('[data-qa="evening-out"]');
check((await names(friend)).includes('Mara') && (await names(friend)).includes('Luis'), 'the friend sits beside the host');
await picture(friend, 'yes');
const calendar = await fetch(WORKER + (await friend.locator('[data-qa="evening-calendar"]').getAttribute('href')));
check(calendar.headers.get('Content-Type')?.startsWith('text/calendar') && (await calendar.text()).includes('BEGIN:VALARM'), 'the calendar gets the evening with a reminder');

await friend.goto(APP);
await friend.getByText(/^Pokerabend: Morgen, 20:00 Uhr/).first().waitFor();
check(true, 'the lobby knows the next evening');
await picture(friend, 'lobby');

await host.reload();
await host.locator('[data-qa="evening-move"]').click();
await host.locator('.evening-move input').fill(start.replace('T20:00', 'T21:30'));
await picture(host, 'move');
await host.locator('[data-qa="evening-move-save"]').click();
await host.getByText('21:30 Uhr').first().waitFor();
check((await names(host)).includes('Mara'), 'the host sees who comes, and the new time');
await host.locator('[data-qa="evening-call-off"]').click();
await picture(host, 'call-off');
await host.locator('[data-qa="evening-call-off-confirm"]').click();
await host.getByText('Dieser Pokerabend ist abgesagt').waitFor();
await picture(host, 'off');
check((await (await friend.request.get(`${APP}/api/evenings${path.slice(6)}`)).json()).cancelled === true, 'and the friend can read that it is off');
const other = await visit('/abend/ABCDEFGHJKLM');
await other.getByText('Diesen Pokerabend gibt es nicht mehr').waitFor();
check(errors.length === 0, `no page errors ${errors.join(' | ')}`);
await browser.close();
process.exit(failed ? 1 : 0);
