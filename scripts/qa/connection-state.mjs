/**
 * What the player sees when something between the browser and the table goes wrong. Every state has a way on.
 *   node scripts/qa/connection-state.mjs [WxH,...]
 */
import { launch, openPage, MockRoom, BASE, settle, shot } from './harness.mjs';

const sizes = (process.argv[2] ?? '393x852,1366x768').split(',').map((s) => s.split('x').map(Number));
const ROOM = 'CLUB-QA234';
const fails = [];
const check = (ok, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) fails.push(msg);
};
async function until(fn, ms = 6000) {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
}
const gate = (page) => page.locator('[data-qa="table-gate"]');
const seatNames = (page) => page.locator('[data-qa="seat"] .kyoto-player-name').allTextContents();
const error = (code, message) => JSON.stringify({ type: 'error', code, message });

const scenes = {
  /** Private window with blocked storage: the page works, and a lost connection finds the same seat again. */
  async 'blocked storage'({ browser, id, size }) {
    const room = await new MockRoom({ frozen: false }).init();
    const page = await openPage(browser, size);
    await page.addInitScript(() => {
      for (const kind of ['localStorage', 'sessionStorage']) {
        Object.defineProperty(window, kind, { get: () => { throw new DOMException('blocked', 'SecurityError'); } });
      }
    });
    await room.attach(page);
    await page.goto(`${BASE}/`);
    await page.waitForSelector('[data-qa="lobby"]');
    await page.goto(`${BASE}/room/${ROOM}`);
    await until(async () => (await page.locator('[data-qa="seat"], [data-qa="mobile-room"], .kyoto-stage').count()) > 0);
    await room.seatHero(2, 'Luis');
    check(await until(async () => (await seatNames(page)).includes('Luis')), `${id} the player sits`);
    room.pageConns.get(room.pageConnId).close({ code: 1012 });
    await room.table.disconnect(room.pageConnId);
    const started = Date.now();
    check(await until(() => room.state().seats[2]?.isConnected, 3000), `${id} back in the same seat ${Date.now() - started} ms after the connection broke`);
    check(page.errors.filter((e) => !e.includes('WebSocket')).length === 0, `${id} no page errors ${page.errors.join(' | ')}`);
  },

  /** A line at the action buttons tells it, and the status line no longer names a turn that may be over. */
  async 'lost connection'({ page, id, size }) {
    const room = await new MockRoom().init();
    await room.attach(page);
    await page.goto(`${BASE}/room/${ROOM}`);
    await room.fill(0);
    await room.seatHero(0, 'Luis');
    await room.start();
    await settle(page, 1200);
    let away = true;
    await page.routeWebSocket(/\/parties\/main\//, (ws) => {
      if (away) return void ws.close({ code: 1006 });
      room.pageConns.set('again', ws);
      void room.table.connect('again', {});
    });
    room.pageConns.get(room.pageConnId).close({ code: 1012 });
    const line = async () => (await page.locator('[data-qa="turn-banner"]').allTextContents()).join('');
    const lost = page.locator('[data-qa="connection-line"]');
    check(await until(async () => /^Keine Verbindung/.test((await lost.allTextContents()).join(''))), `${id} a line says that the connection is gone (${(await lost.allTextContents()).join('')})`);
    check(await until(async () => (await line()) === ''), `${id} the status line names no turn meanwhile (${await line()})`);
    await shot(page, `connection/${size.w}-lost`);
    away = false;
    check(await until(async () => /am Zug/.test(await line()) && (await lost.count()) === 0, 12_000), `${id} back at the table it names the turn again (${await line()})`);
  },

  /** A move made while the line is down arrives with the line: the last one, if there were two. */
  async 'move while away'({ page, id }) {
    const room = await new MockRoom({ seats: 2 }).init();
    await room.attach(page);
    await page.goto(`${BASE}/room/${ROOM}`);
    await room.fill(0);
    await room.seatHero(0, 'Luis');
    await room.start();
    const move = page.getByRole('button', { name: /^(Check|Call)/ }).first();
    await move.waitFor();
    await settle(page, 1200);
    let away = true;
    await page.routeWebSocket(/\/parties\/main\//, (ws) => {
      if (away) return void ws.close({ code: 1006 });
      ws.onMessage((raw) => room.sent.push(JSON.parse(String(raw))));
      room.pageConns.set('again', ws);
      void room.table.connect('again', {});
    });
    room.pageConns.get(room.pageConnId).close({ code: 1012 });
    check(await until(async () => /Dein Zug wird (nach)?gesendet/.test((await page.locator('[data-qa="connection-line"]').allTextContents()).join(''))), `${id} the line says that a move is kept`);
    // Beside the table it is as wide as the time bar and stands clear of it.
    const place = await page.evaluate(() => {
      const [note, time] = ['.hud-lost', '.act-time'].map((s) => document.querySelector(s)?.getBoundingClientRect());
      return note && { wider: Math.round(note.width - time.width), above: Math.round(time.top - note.bottom) };
    });
    if (place) check(place.wider === 0 && place.above >= 4, `${id} it is as wide as the bar and clear of the time (${place.wider} px wider, ${place.above} px above)`);
    await move.click();
    await settle(page, 1800);
    await page.getByRole('button', { name: 'Fold', exact: true }).first().click();
    const { handId } = room.state();
    const before = room.sent.length;
    away = false;
    const moves = () => room.sent.slice(before).filter((m) => m.type === 'game:action' && m.handId === handId).map((m) => m.action);
    await until(() => moves().length, 12_000);
    await settle(page, 300);
    check(moves().join() === 'fold', `${id} Call and then Fold while the line is down: the table hears only the Fold (${moves().join()})`);
  },

  /** The table was started anew and no longer knows the player: it asks for the password instead of waiting for ever. */
  async 'password after a restart'({ page, id, size }) {
    const room = await new MockRoom().init();
    await room.attach(page);
    await page.goto(`${BASE}/room/${ROOM}`);
    await room.fill(0);
    await room.seatHero(0, 'Luis');
    await page.routeWebSocket(/\/parties\/main\//, (ws) => {
      ws.send(error('SESSION_EXPIRED', 'Sitzung'));
      ws.send(error('PASSWORD_REQUIRED', 'Passwort'));
    });
    room.pageConns.get(room.pageConnId).close({ code: 1012 });
    check(await until(async () => (await page.locator('input[type="password"]').count()) === 1, 12_000), `${id} the password is asked for`);
    await shot(page, `connection/${size.w}-password-again`);
  },

  async 'full table'({ page, id, size }) {
    let full = true;
    const room = await new MockRoom().init();
    await room.attach(page);
    await page.routeWebSocket(/\/parties\/main\//, (ws) => {
      if (full) return void ws.close({ code: 1013, reason: 'room full' });
      const connId = 'late';
      room.pageConns.set(connId, ws);
      void room.table.connect(connId, {});
    });
    await page.goto(`${BASE}/room/${ROOM}`);
    check(await until(async () => (await gate(page).textContent())?.includes('zu viele')), `${id} a full table says so`);
    await shot(page, `connection/${size.w}-full`);
    full = false;
    await page.getByRole('button', { name: 'Erneut versuchen' }).click();
    check(await until(async () => (await gate(page).count()) === 0), `${id} trying again opens the table once there is room`);
  },

  async 'silent table'({ page, id, size }) {
    await page.clock.install();
    let sockets = 0;
    await page.routeWebSocket(/\/parties\/main\//, () => void (sockets += 1));
    await page.goto(`${BASE}/room/${ROOM}`);
    await until(() => sockets > 0);
    await gate(page).waitFor();
    check((await gate(page).textContent()).includes('wird geladen'), `${id} loading is announced`);
    await page.clock.fastForward(7000);
    check(await until(async () => (await gate(page).textContent()).includes('antwortet gerade nicht')), `${id} a table that does not answer is named`);
    await shot(page, `connection/${size.w}-silent`);
    await page.locator('[data-qa="gate-lobby"]').click();
    check(await until(async () => (await page.locator('[data-qa="lobby"]').count()) === 1), `${id} there is a way back to the lobby`);
  },

  async 'wrong password'({ page, id, size }) {
    await page.routeWebSocket(/\/parties\/main\//, (ws) => {
      const pw = new URL(ws.url()).searchParams.get('pw');
      setTimeout(() => ws.send(pw ? error('WRONG_PASSWORD', 'Falsches Passwort.') : error('PASSWORD_REQUIRED', 'Passwort')), 150);
    });
    await page.goto(`${BASE}/room/${ROOM}`);
    const field = page.locator('input[type="password"]');
    await field.fill('sommer');
    const same = await field.elementHandle();
    await page.getByRole('button', { name: 'Tisch öffnen' }).click();
    check(await until(async () => (await page.getByRole('alert').textContent({ timeout: 100 }).catch(() => ''))?.includes('stimmt nicht')), `${id} a wrong password is named`);
    check((await field.inputValue()) === 'sommer' && (await same.evaluate((el) => el.isConnected)), `${id} the typed password stays`);
    await shot(page, `connection/${size.w}-password`);
  },

  /** The remembered name is taken: the dialog opens and another name gets the seat. */
  async 'name taken'({ page, id, size }) {
    const room = await new MockRoom().init();
    await room.attach(page);
    await page.addInitScript(() => localStorage.setItem('pokerclub:name', 'Mara'));
    await page.goto(`${BASE}/room/${ROOM}`);
    await room.fill(0, 2);
    await settle(page, 500);
    const quick = page.locator('[data-qa="quick-seat"]');
    if (await quick.count()) await quick.click();
    else {
      await page.locator('.kyoto-empty-seat, [data-qa="empty-seat"]').first().click();
      await page.getByRole('button', { name: 'Platz nehmen' }).click();
    }
    const problem = page.locator('.hud-modal [role="alert"]');
    check(await until(async () => (await problem.count()) === 1), `${id} a taken name asks for another one`);
    await shot(page, `connection/${size.w}-name`);
    await page.locator('.hud-modal input').fill('Luis');
    await page.locator('.hud-modal button[type="submit"]').click();
    check(await until(() => room.state().seats.some((s) => s?.name === 'Luis')), `${id} the new name gets the seat`);
    check((await page.locator('.hud-modal').count()) === 0, `${id} and the dialog is gone`);
  },

  /** The device clock is seven minutes ahead: the turn clock still counts the server's seconds. */
  async 'wrong device clock'({ page, id }) {
    const room = await new MockRoom({ seats: 2, timer: 30 }).init();
    await room.attach(page);
    await page.clock.setFixedTime(room.clock + 7 * 60_000);
    await page.goto(`${BASE}/room/${ROOM}`);
    await settle(page, 400);
    await room.fill(0);
    await room.seatHero(0);
    await room.start();
    let numbers = [];
    const read = async () => (numbers = await page.locator('[data-qa="seat"] .tabular-nums').allTextContents()).includes('30');
    await until(read);
    check(numbers.includes('30'), `${id} the turn clock shows 30 seconds (${numbers.join(', ')})`);
  },

  /** An error while drawing is caught. */
  async 'drawing fails'({ page, id, size }) {
    const room = await new MockRoom({ patch: (s) => ({ ...s, seats: 'broken' }) }).init();
    await room.attach(page);
    await page.goto(`${BASE}/room/${ROOM}`);
    check(await until(async () => (await page.locator('[data-qa="error-gate"]').count()) === 1), `${id} an error while drawing shows a way on`);
    await shot(page, `connection/${size.w}-error`);
  },
};

const browser = await launch();
await Promise.all(sizes.map(async ([w, h]) => {
  for (const [name, run] of Object.entries(scenes)) {
    const size = { w, h };
    const id = `${w}x${h} ${name}:`;
    const page = await openPage(browser, size);
    await run({ browser, page, id, size }).catch((e) => check(false, `${id} ${String(e).split('\n')[0]}`));
    await page.context().close();
  }
}));
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall connection checks passed');
process.exit(fails.length ? 1 : 0);
