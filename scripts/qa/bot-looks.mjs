/**
 * Bots wear cosmetics in different amounts (party/botLook.ts): a 9-seat bot table where at least one bot wears
 * nothing, one a single piece and one a whole set. Checks that the table draws every worn frame, card back, badge
 * and title, that bare bots stay bare, that every bot chip set shows, and that the page has no
 * errors. A worn title stands on one line inside its circle, or is left out where the circle is too small for it.
 *   node scripts/qa/bot-looks.mjs [WxH,...] [tag]
 */
import fs from 'node:fs';
import path from 'node:path';
import { launch, openPage, MockRoom, BASE, OUT as QA_OUT, settle } from './harness.mjs';

const OUT = path.join(QA_OUT, process.argv[3] ?? 'bot-looks');
fs.mkdirSync(OUT, { recursive: true });
const fails = [];
const check = (ok, m) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${m}`); if (!ok) fails.push(m); };
const browser = await launch();
const sizes = (process.argv[2] ?? '1440x900,1024x768,844x390,393x852').split(',').map((s) => s.split('x').map(Number));
const SLOTS = ['frame', 'deck', 'chips', 'throw', 'badge', 'title', 'win'];
const worn = (seat) => SLOTS.filter((k) => seat[k]);

/** A room whose bots show the whole range: bare, one piece, a whole set. */
async function variedRoom() {
  for (let tries = 0; tries < 40; tries++) {
    const room = await new MockRoom({ seats: 9, bots: true, frozen: false, stack: 2000 }).init();
    const bots = room.state().seats.filter((s) => s?.isBot);
    const n = bots.map((b) => worn(b).length);
    if (bots.length >= 8 && n.includes(0) && n.includes(1) && n.some((x) => x >= 4)) return room;
    room.table.dispose?.();
  }
  throw new Error('no varied bot table in 40 tries');
}

for (const [w, h] of sizes) {
  const id = `${w}x${h}`;
  const room = await variedRoom();
  const page = await openPage(browser, { w, h, ...(Math.min(w, h) < 600 ? { touch: true } : {}) });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForFunction(() => !!document.querySelector('[data-qa="seat"], [data-qa="portrait-table"], .kyoto-stage'), null, { timeout: 15000 });
  await settle(page, 1200);
  const looks = room.state().seats.filter((s) => s?.isBot).map((s) => ({ seat: s.seatIndex, name: s.name, explicit: !!s.isExplicitBot, look: Object.fromEntries(worn(s).map((k) => [k, s[k]])) }));
  for (const l of looks) console.log(`     seat ${l.seat} ${l.name.padEnd(14)} ${Object.keys(l.look).length ? JSON.stringify(l.look) : '(nichts)'}`);
  await page.screenshot({ path: `${OUT}/bots-${id}-watch.png` });

  // What the page draws per seat (found by name): frame finish, badge, title; chip sets anywhere on the table.
  const drawn = await page.evaluate(() => {
    const out = {};
    for (const el of document.querySelectorAll('[data-qa="seat"]')) {
      const name = el.querySelector('.kyoto-player-name')?.textContent?.trim();
      if (!name) continue;
      out[name] = {
        finish: el.querySelector('[data-finish]')?.getAttribute('data-finish') ?? null,
        badge: !!el.querySelector('.kyoto-seat-badge'),
        title: el.querySelector('[data-qa="seat-title"]')?.textContent ?? null,
      };
    }
    const skins = [...new Set([...document.querySelectorAll('[data-skin]')].map((e) => e.getAttribute('data-skin')))];
    return { seats: out, skins };
  });
  fs.writeFileSync(`${OUT}/bots-${id}.json`, JSON.stringify({ looks, drawn }, null, 2));
  const seen = Object.keys(drawn.seats).length;
  check(seen >= 8, `${id} page shows the bot seats (${seen})`);
  for (const l of looks) {
    const d = drawn.seats[l.name];
    if (!d) { check(false, `${id} seat ${l.seat} ${l.name} not found on the page`); continue; }
    check((d.finish ?? undefined) === l.look.frame, `${id} ${l.name}: frame ${l.look.frame ?? 'none'} (${d.finish ?? 'none'})`);
    check(d.badge === !!l.look.badge, `${id} ${l.name}: badge ${l.look.badge ?? 'none'} (${d.badge})`);
    check(!!d.title === !!l.look.title, `${id} ${l.name}: title ${l.look.title ?? 'none'} (${d.title ?? 'none'})`);
  }
  const botSets = [...new Set(looks.map((l) => l.look.chips).filter(Boolean))].sort();
  // The upright phone draws no stacks of the others, only what they have bet.
  const allSets = h > w ? drawn.skins.every((s) => botSets.includes(s)) : drawn.skins.sort().join() === botSets.join();
  check(allSets, `${id} the chip sets of the bots are on the table ${JSON.stringify(drawn.skins)}`);

  // Sit down and play a little: worn card backs, own chips, win moments of bots.
  await room.seatHero(0, 'Luis');
  await page.waitForTimeout(9000);
  await page.screenshot({ path: `${OUT}/bots-${id}-play.png` });
  const playSkins = await page.evaluate(() => [...new Set([...document.querySelectorAll('[data-skin]')].map((e) => e.getAttribute('data-skin')))]);
  check(playSkins.every((s) => botSets.includes(s)), `${id} in play only chip sets somebody wears ${JSON.stringify(playSkins)}`);
  const backs = await page.evaluate(() => [...document.querySelectorAll('img')].map((i) => i.getAttribute('src') ?? '').filter((s) => /assets\/cards\/deck-/.test(s)).length);
  const anyDeck = room.state().seats.some((s) => s?.isBot && s.deck && s.hasCards);
  if (anyDeck) check(backs > 0, `${id} a bot's own card back shows on its cards (${backs} imgs)`);
  check(errors.length === 0, `${id} no page errors ${errors.slice(0, 2).join(' | ')}`);
  await page.close();
  room.table.dispose?.();
}

// Worn titles on every seat of a six-seat table (marked bots carry BOT instead, so these are players).
const TITLES = ['title_quiet_shark', 'title_night_owl'];
for (const [w, h] of sizes) {
  const wear = (st) => ({ ...st, seats: st.seats.map((s, i) => s && { ...s, isHost: false, title: TITLES[i % TITLES.length] }) });
  const room = await new MockRoom({ seats: 6, patch: wear }).init();
  const page = await openPage(browser, { w, h, ...(Math.min(w, h) < 600 ? { touch: true } : {}) });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await room.seatHero(0, 'Luis');
  await room.fill(0);
  await page.waitForFunction(() => document.querySelectorAll('[data-qa="seat"]').length === 6, null, { timeout: 15000 });
  await settle(page, 900);
  await page.screenshot({ path: `${OUT}/titles-${w}x${h}.png` });
  const seen = await page.evaluate(() => [...document.querySelectorAll('[data-qa="seat"]')].map((el) => {
    const words = document.createRange();
    words.selectNodeContents(el.querySelector('[data-qa="seat-title"]'));
    const t = words.getBoundingClientRect();
    const c = el.querySelector('.kyoto-seat-body').getBoundingClientRect();
    // How far the ends of the line lie from the centre of the circle (1 = its outer edge, the wood starts at 0.84).
    const reach = Math.hypot(t.width / 2, t.top + t.height / 2 - c.top - c.height / 2) / (c.width / 2);
    return { shown: t.width > 0, lines: words.getClientRects().length, reach: Number(reach.toFixed(2)) };
  }));
  const bad = seen.filter((t) => t.shown && (t.lines > 1 || t.reach > 0.86));
  check(!bad.length, `${w}x${h} worn titles: ${seen.filter((t) => t.shown).length} of 6 shown, one line inside the circle ${bad.length ? JSON.stringify(bad) : ''}`);
  await page.close();
  room.table.dispose?.();
}

await browser.close();
console.log(fails.length ? `\n${fails.length} FAIL` : '\nall ok');
process.exit(fails.length ? 1 : 0);
