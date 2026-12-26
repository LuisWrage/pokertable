/**
 * The second player for the simulator: a real browser that sits down at the table of the app and keeps checking or
 * calling. The app's own test steers it over http, so both sides of a hand are played by real clients.
 *   node scripts/dev.mjs                 the site on this computer, with a fresh dist/ (npx vite build)
 *   node scripts/ios/partner.mjs         listens on http://localhost:7788
 *
 *   POST /join {"code":"CLUB-…"}   opens /room/<code>, sits down as "Partner"; answers with the state once it sits
 *   GET /state                     {seated, hands, phase, moves, returns, mySeatOnce, error} as this browser sees the table
 *
 * `hands`: finished hands. `moves`: turns the other player ended themselves, with time left on the clock. `returns`: how
 * often the other player was gone and came back. `mySeatOnce`: no name sits twice. PARTNER_SITE and PARTNER_PORT point it elsewhere.
 */
import http from 'node:http';
import { launch, openPage } from '../qa/harness.mjs';

const SITE = process.env.PARTNER_SITE ?? 'http://localhost:8787';
const PORT = Number(process.env.PARTNER_PORT ?? 7788);
const NAME = 'Partner';
const CODE = /^[A-Z]+-[A-Z0-9]{3,12}$/;
const LOOK_MS = 200;
/** So much was left on the clock when a turn ended: then the player ended it, not the server. */
const SPARE_MS = 3000;

const browser = await launch();
/** The visit that runs now; a second /join leaves the first table. */
let visit = null;
/** Why the last /join came to nothing. */
let refused = null;

const report = () => {
  const table = visit?.table;
  const names = table?.seats.filter(Boolean).map((seat) => seat.name) ?? [];
  return {
    seated: names.length,
    hands: table?.evening?.hands ?? 0,
    phase: table?.street ?? 'none',
    moves: visit?.moves ?? 0,
    returns: visit?.returns ?? 0,
    mySeatOnce: new Set(names).size === names.length,
    error: visit?.error ?? refused,
  };
};

/** What the step from one state to the next says about the other player. */
function watchOther(now, before, after, clock) {
  const other = (table) => table.seats.find((seat) => seat && seat.name !== NAME && !seat.isBot);
  const [was, is] = [before && other(before), other(after)];
  if (!was || !is || was.playerId !== is.playerId) return;
  if (!was.isConnected && is.isConnected) now.returns += 1;
  const turnOver = after.activeSeatIndex !== was.seatIndex || after.actionSeq !== before.actionSeq;
  if (before.activeSeatIndex === was.seatIndex && turnOver && before.turnDeadlineTs - clock > SPARE_MS) now.moves += 1;
}

/** Keeps the last table state the server sent to this page. */
function listen(now) {
  now.page.on('websocket', (socket) => socket.on('framereceived', ({ payload }) => {
    if (!String(payload).includes('"state:sync"')) return;
    const { state, now: clock = Date.now() } = JSON.parse(String(payload));
    watchOther(now, now.table, state, clock);
    now.table = state;
  }));
  now.page.on('pageerror', (e) => (now.error = `page error: ${e.message}`));
}

/** One look at the table: deal if this browser is asked to, check or call when it is its turn, buy in again. */
async function play(now) {
  for (const button of [now.page.locator('.kyoto-btn-call:enabled:visible'), now.page.locator('[data-qa="casual-rebuy"]:enabled:visible'), now.page.getByRole('button', { name: 'Hand starten', exact: true })]) {
    // The turn can pass between the look and the click; the next look sees the table as it is then.
    if (await button.count()) await button.first().click({ timeout: 1000 }).catch(() => {});
  }
}

async function join(code) {
  await visit?.page.context().close();
  refused = null;
  // Small, calm and without pictures: the simulator beside it needs the computer.
  const page = await openPage(browser, { w: 1024, h: 640, touch: false, floppy: 'off', reducedMotion: 'reduce' });
  const now = { page, table: null, moves: 0, returns: 0, error: null };
  visit = now;
  listen(now);
  await page.route(/\.(?:png|webp|jpe?g|svg|mp3)$/, (route) => route.abort());
  await page.addInitScript((name) => localStorage.setItem('pokerclub:name', name), NAME);
  await page.goto(`${SITE}/room/${code}`);
  await page.locator('[data-qa="empty-seat"]:visible').first().click({ timeout: 20_000 });
  const ask = page.locator('.hud-modal button[type="submit"]');
  await page.locator('[data-qa="seat"].is-hero').or(ask).first().waitFor({ timeout: 10_000 });
  if (await ask.isVisible()) await ask.click();
  await page.locator('[data-qa="seat"].is-hero').waitFor({ timeout: 10_000 });
}

/** Looks at the table again and again for as long as the partner lives. */
async function watch() {
  for (;;) {
    const now = visit;
    if (now && !now.page.isClosed()) await play(now).catch(() => {});
    await new Promise((r) => setTimeout(r, LOOK_MS));
  }
}

const answer = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};

async function serve(req, res) {
  if (req.method === 'GET' && req.url === '/state') return answer(res, 200, report());
  if (req.method !== 'POST' || req.url !== '/join') return answer(res, 404, { error: 'not found' });
  let text = '';
  for await (const part of req) text += part;
  let code;
  try {
    ({ code } = JSON.parse(text));
  } catch {
    code = null;
  }
  if (typeof code !== 'string' || !CODE.test(code)) return answer(res, 400, { error: 'code is missing or not a room code' });
  try {
    await join(code);
    return answer(res, 200, report());
  } catch (e) {
    refused = String(e.message ?? e).split('\n')[0];
    return answer(res, 502, report());
  }
}

const server = http.createServer((req, res) => void serve(req, res));

const stop = async () => {
  server.close();
  await browser.close();
  process.exit(0);
};
process.on('SIGINT', () => void stop());
process.on('SIGTERM', () => void stop());
server.listen(PORT, 'localhost', () => console.log(`partner: http://localhost:${PORT}, table at ${SITE}`));
await watch();
