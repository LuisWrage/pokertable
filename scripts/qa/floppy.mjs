/**
 * Floppy, the little croupier (src/croupier, components/croupier): every explanation of a first hand, one after the
 * other. His note stays inside the window, next to him, and off the own cards, the own stool and the button he
 * explains. While he is asked a tap only explains and sends nothing. "Hab ich verstanden", the switch in the menu, the
 * clock that ran out, the intro round of a new player, and a table that plays on when he breaks.
 *   node scripts/qa/floppy.mjs [WxH:seats,...] [hand|alone|understood|colors|slow|reduced|broken|intro]
 */
import { BASE, MockRoom, heroDeck, launch, openPage, raiseThenFold, settle, shot } from './harness.mjs';

const sizes = (process.argv[2] ?? '393x852:6,360x740:9,844x390:6,1024x768:9,1440x900:6').split(',');
const only = process.argv[3];
const fails = [];
const check = (ok, id, msg) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${id} ${msg}`);
  if (!ok) fails.push(`${id} ${msg}`);
};
const BUTTON = { fold: 'fold', call: 'call', raise: 'raise', check: 'check' };

/** Everything that must not lie under the note, and what must lie on it. Returns the problems in words. */
const lookAt = (page, button) => page.evaluate((action) => {
  const box = (el) => el.getBoundingClientRect();
  const seen = (sel) => [...document.querySelectorAll(sel)].filter((el) => box(el).width > 0 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
  const note = seen('.croupier-note').map(box).at(-1);
  if (!note) return ['no note'];
  const bad = [];
  if (note.left < 0 || note.top < 0 || note.right > innerWidth || note.bottom > innerHeight) bad.push('note leaves the window');
  const under = (b, air = 0) => b.left < note.right - air && b.right > note.left + air && b.top < note.bottom - air && b.bottom > note.top + air;
  const within = (b) => b.left >= note.left && b.right <= note.right && b.top >= note.top && b.bottom <= note.bottom + 1;
  for (const el of seen('.croupier-words h2, .croupier-words p, .croupier-enough, .croupier-next, .croupier-done, .croupier-question, .suit-choice-option')) if (!within(box(el))) bad.push(`${el.className || el.tagName} leaves the note`);
  const [enough] = seen('.croupier-enough');
  const [next] = seen('.croupier-next');
  if (enough && next && box(enough).right > box(next).left) bad.push('the two buttons touch');
  // Dealt cards are turned a little, their boxes are larger than they are.
  if (seen('[data-hero-cards] .kyoto-pcard, .pt-cards--hero .kyoto-pcard').some((el) => under(box(el), 4))) bad.push('note on the own cards');
  if (seen('.kyoto-seat.is-hero').some((el) => under(box(el), 1))) bad.push('note on the own stool');
  if (action) {
    const [b] = seen(`.m-btn[data-action="${action}"], .kyoto-btn[data-action="${action}"], .m-btn--${action}, .kyoto-btn-${action}`);
    if (!b) bad.push(`no ${action} button`);
    else if (under(box(b))) bad.push(`note on the ${action} button`);
  }
  return bad;
}, button ?? null);

/** Plays one hand against scripted opponents; the page belongs to somebody who has never played. */
async function scene(browser, { w, h, seats, options = {}, stored = {} }) {
  const page = await openPage(browser, { w, h, suits: null, ...options, floppy: 'explains' });
  const room = await new MockRoom({
    seats, roomCode: 'CLUB-QA234', decks: [heroDeck(seats, ['7D', '7S'], ['KH', '7C', '4D', '2S', 'JC']), heroDeck(seats)],
    timings: { showdownHoldMs: 60_000, showWindowMs: 60_000 }, ...options.room,
  }).init();
  await page.addInitScript((p) => {
    if (p.broken) delete HTMLCanvasElement.prototype.getContext;
    if (!localStorage.getItem('pokerclub:croupier')) localStorage.setItem('pokerclub:croupier', JSON.stringify({ hands: 0, understood: false, seen: [], on: true, ...p }));
  }, stored);
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.locator('.kyoto-stage').first().waitFor();
  await room.fill(0);
  await room.seatHero(0, 'Pia');
  const qa = (k) => page.locator(`[data-qa="${k}"]`);
  const says = (id) => page.waitForFunction((want) => document.querySelector('[data-qa="croupier"]')?.dataset.says === want, id, { timeout: 30_000 });
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('pokerclub:croupier')));
  return { page, room, qa, says, saved, close: () => page.context().close().then(() => room.table.dispose()) };
}

async function part(id, open, steps) {
  const s = await open();
  try {
    await steps(s);
    const errors = s.page.errors.filter((e) => !/WebSocket|ERR_ABORTED|favicon|502/.test(e));
    check(errors.length === 0, id, `no page errors ${errors.join(' | ')}`);
  } catch (e) {
    await shot(s.page, `floppy/${id.replace(/\W+/g, '-')}-threw`);
    check(false, id, `threw: ${String(e).split('\n').slice(0, 2).join(' ')}`);
  } finally {
    await s.close();
  }
}

/** Both looks are whole on the note; a tap changes the cards on the table, the choice stays. */
async function chooseSuits(id, page, qa) {
  const own = () => page.locator('[data-hero-cards] img.kyoto-card, .pt-cards--hero img.kyoto-card').evaluateAll((all) => all.map((i) => i.getAttribute('src')).filter((s) => /7D/.test(s)));
  check((await own()).every((s) => s.includes('/classic/')), id, 'the cards start in red and black');
  await qa('suits-four').click();
  await settle(page, 400);
  await shot(page, `floppy/${id.replace(/\W+/g, '-')}-suits-four`);
  const now = await own();
  check(now.length > 0 && now.every((s) => s.includes('/4color/')), id, 'a tap gives the own cards four colours');
  check((await page.locator('.suit-choice-option').evaluateAll((all) => all.every((b) => b.scrollWidth <= b.clientWidth + 1 && b.getBoundingClientRect().height >= 44))), id, 'the words fit under both pictures');
  await qa('croupier-done').click();
  check((await page.evaluate(() => localStorage.getItem('pokerclub:suit-colors'))) === 'four', id, 'the choice is remembered');
}

/** The answer closes the question, and nothing else opens. */
async function silent(id, page) {
  await page.locator('.croupier-note').waitFor({ state: 'detached', timeout: 3000 }).catch(() => {});
  let spoke = '';
  for (let k = 0; k < 10 && !spoke; k++) {
    if (k) await settle(page, 300);
    spoke = await page.evaluate(() => document.querySelector('[data-qa="croupier"]').dataset.says || (document.querySelector('.croupier-note') ? 'a note' : ''));
  }
  check(!spoke, id, `after "Fertig" he is quiet ${spoke}`);
}

/** Waits until he explains it, checks that it covers nothing, takes a picture. */
const giver = (id, page, says) => async (lesson) => {
  await says(lesson);
  await settle(page, 1300);
  const bad = await lookAt(page, BUTTON[lesson]);
  check(bad.length === 0, id, `${lesson} ${bad.join(', ')}`);
  await shot(page, `floppy/${id.replace(/\W+/g, '-')}-${lesson}`);
};

/** The second hand brings what the first one left out: the blinds and raising. */
const secondHand = (id) => async ({ page, room, qa, says }) => {
  const given = giver(id, page, says);
  await room.start();
  await given('blind');
  await qa('croupier-next').click();
  await room.runTo(0, raiseThenFold(25));
  await given('raise');
};

const firstHand = (id) => async ({ page, room, qa, says, saved }) => {
  const given = giver(id, page, says);
  await room.start();
  await given('hello');
  await qa('croupier-next').click();
  await given('cards');
  await qa('croupier-next').click();
  await room.runTo(0, raiseThenFold(25));
  for (const lesson of ['fold', 'call']) {
    await given(lesson);
    await qa('croupier-next').click();
  }
  await settle(page, 700);

  await qa('croupier-tap').click();
  await given('ask');
  const point = async (selector) => {
    const b = await page.locator(selector).first().boundingBox();
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await settle(page, 1000);
    return page.locator('.croupier-words h2').last().textContent();
  };
  check((await point('[data-action="call"]')) === 'Call', id, 'a tap on Call explains it');
  const onCall = await lookAt(page, 'call');
  check(onCall.length === 0, id, `the answer to Call ${onCall.join(', ')}`);
  check((await point('.m-pot, .kyoto-pot-plate')) === 'Pot', id, 'a tap on the pot explains it');
  const onPot = await lookAt(page);
  check(onPot.length === 0, id, `the answer to Pot ${onPot.join(', ')}`);
  check(room.actions().length === 0, id, 'nothing was played while he was asked');
  await qa('croupier-done').click();
  await settle(page, 700);
  await page.locator('[data-action="call"]').click();
  await settle(page, 200);
  check(room.actions().length === 1, id, 'afterwards Call plays');

  await room.runTo(0);
  await given('check');
  while (room.state().activeSeatIndex === 0) {
    await page.locator('[data-action="check"]').click();
    await settle(page, 250);
    await room.runTo(0);
  }
  await given('win');
  await qa('croupier-next').click();
  await given('here');
  await qa('croupier-done').click();
  await given('suits');
  await chooseSuits(id, page, qa);
  await silent(id, page);
  const p = await saved();
  check(p.hands === 1 && !p.understood, id, 'one hand is counted');
};

/** Understood in the middle of the first turn, then the switch in the menu. */
const enough = (id) => async ({ page, room, qa, says, saved }) => {
  await room.start();
  await says('hello');
  await settle(page, 900);
  await qa('croupier-understood').click();
  await says('here');
  await settle(page, 900);
  await qa('croupier-done').click();
  check((await saved()).understood, id, 'it is remembered');
  await room.runTo(0, raiseThenFold(25));
  await settle(page, 1500);
  check((await page.locator('.croupier-note').count()) === 0, id, 'he stays silent on the own turn');
  check(await qa('croupier-tap').isVisible(), id, 'he still stands there and can be asked');
  await page.locator('[aria-label="Menü öffnen"], [aria-label="Abrechnung öffnen"]').click();
  await page.getByRole('switch', { name: /Floppy/ }).click();
  await settle(page, 300);
  await page.keyboard.press('Escape');
  await settle(page, 700);
  check((await qa('croupier-tap').count()) === 0, id, 'switched off he is gone');
};

/** Somebody who knows the game: asked once, before the first hand, and the menu changes it again. Cards that are dealt meanwhile do not move the question. */
const colors = (id) => async ({ page, room, qa, says }) => {
  await says('suits');
  await settle(page, 1300);
  const bad = await lookAt(page);
  check(bad.length === 0, id, `the question ${bad.join(', ')}`);
  await shot(page, `floppy/${id.replace(/\W+/g, '-')}`);
  await page.evaluate(() => {
    window.places = new Set();
    const look = () => {
      const note = document.querySelector('.croupier-note');
      if (note) window.places.add(note.style.transform);
      requestAnimationFrame(look);
    };
    look();
  });
  await room.start();
  await settle(page, 2500);
  const places = await page.evaluate(() => [...window.places]);
  check(places.length === 1, id, `the question keeps its place while cards are dealt ${places.length > 1 ? places.join(' ') : ''}`);
  const dealt = await lookAt(page);
  check(dealt.length === 0, id, `the question over a new hand ${dealt.join(', ')}`);
  await shot(page, `floppy/${id.replace(/\W+/g, '-')}-dealt`);
  await qa('croupier-done').click();
  await silent(id, page);
  check((await page.evaluate(() => localStorage.getItem('pokerclub:suit-colors'))) === 'classic', id, '"Fertig" keeps red and black');
  await page.locator('[aria-label="Menü öffnen"], [aria-label="Abrechnung öffnen"]').click();
  await qa('suits-four').scrollIntoViewIfNeeded();
  await settle(page, 500);
  await shot(page, `floppy/${id.replace(/\W+/g, '-')}-menu`);
  await qa('suits-four').click();
  check((await page.evaluate(() => localStorage.getItem('pokerclub:suit-colors'))) === 'four', id, 'the menu changes it');
};

/** Everybody else steps out: the pot is won without a showdown. */
const alone = (id) => async ({ page, room, says }) => {
  await room.start();
  await room.runTo(0, () => ['fold']);
  // A tap in the first moment of the turn does not count (TAP_GUARD_MS).
  await settle(page, 500);
  await page.locator('[data-action="call"]').click();
  await settle(page, 200);
  await room.runTo(0, () => ['fold']);
  await says('alone');
  await settle(page, 1300);
  const bad = await lookAt(page);
  check(bad.length === 0, id, `the pot without a showdown ${bad.join(', ')}`);
  await shot(page, `floppy/${id.replace(/\W+/g, '-')}`);
};

const tooSlow = (id) => async ({ page, room, qa, says }) => {
  await room.start();
  await room.runTo(0, raiseThenFold(25));
  await says('fold');
  await says('late');
  await settle(page, 1200);
  const bad = await lookAt(page);
  check(bad.length === 0, id, `he is sorry about the clock ${bad.join(', ')}`);
  await shot(page, `floppy/${id.replace(/\W+/g, '-')}`);
  await qa('croupier-done').click();
};

/** He cannot be drawn: the hand goes on without him. */
const broken = (id) => async ({ page, room, qa }) => {
  await room.start();
  await room.runTo(0, raiseThenFold(25));
  await settle(page, 1500);
  check((await qa('croupier').count()) === 0, id, 'he is gone');
  await page.locator('[data-action="call"]').click();
  await settle(page, 300);
  check(room.actions().length === 1, id, 'the table plays on');
  page.errors.length = 0; // the error is what this scene is about
};

/** A new player with a name opens an intro table: seated at once, others are there, no own clock. */
async function introRound(browser, id, w, h) {
  const page = await openPage(browser, { w, h, floppy: 'explains' });
  const room = await new MockRoom({ roomCode: 'INTRO-QA2B0001', frozen: false, timings: { botThinkMs: 500, autoStartDelayMs: 500, showWindowMs: 7000, showdownHoldMs: 10_000 } }).init();
  try {
    await page.addInitScript(() => {
      if (localStorage.getItem('pokerclub:name')) return;
      localStorage.setItem('pokerclub:name', 'Pia');
      localStorage.setItem('pokerclub:croupier', JSON.stringify({ hands: 9, understood: false, seen: ['hello', 'blind', 'cards', 'fold', 'call', 'check', 'raise', 'alone', 'win', 'here'], on: true }));
    });
    await room.attach(page);
    await page.goto(`${BASE}/room/INTRO-QA2B0001`);
    await page.waitForFunction(() => document.querySelector('[data-action="fold"], [data-action="check"]'), null, { timeout: 20_000 });
    const st = room.state();
    check(st.seats.filter(Boolean).length >= 4, id, 'other players are there');
    check(st.turnDeadlineTs === null, id, 'no clock on the own turn');
    await settle(page, 600);
    await page.locator('[data-action="fold"]').click();
    await page.waitForFunction(() => document.querySelector('[data-qa="croupier"]')?.dataset.says === 'farewell', null, { timeout: 45_000 });
    await settle(page, 1300);
    const bad = await lookAt(page);
    check(bad.length === 0, id, `after the last hand he says goodbye ${bad.join(', ')}`);
    await shot(page, `floppy/${id.replace(/\W+/g, '-')}`);
    const on = page.locator('[data-qa="croupier-done"]');
    check(/Nächster Tisch/.test(await on.textContent()), id, 'and shows the way to the next table');
    await page.route('**/api/match/watch', (r) => r.fulfill({ json: { roomCode: 'CASUAL-QA2B0002' } }));
    await on.click();
    await page.waitForURL(/CASUAL-QA2B0002/, { timeout: 10_000 });
    check(true, id, 'which is a normal public round');
  } catch (e) {
    await shot(page, `floppy/${id.replace(/\W+/g, '-')}-threw`);
    check(false, id, `threw: ${String(e).split('\n')[0]}`);
  } finally {
    await page.context().close();
    room.table.dispose();
  }
}

const browser = await launch();
try {
  const parsed = sizes.map((s) => s.split(':')).map(([size, seats]) => ({ size, w: +size.split('x')[0], h: +size.split('x')[1], seats: Number(seats ?? 6) }));
  const { size, ...o } = parsed[0];
  const known = ['hello', 'blind', 'cards'];
  const chosen = { options: { suits: 'classic' } };
  /** What it is called, the page and table it needs, what happens there. */
  const scenes = {
    understood: [{ ...o, ...chosen }, enough],
    alone: [{ ...o, ...chosen, stored: { seen: [...known, 'fold', 'call', 'raise'] } }, alone],
    slow: [{ ...o, stored: { seen: known }, options: { ...chosen.options, room: { frozen: false, timer: 20 } } }, tooSlow],
    broken: [{ ...o, ...chosen, stored: { broken: true } }, broken],
    reduced: [{ ...o, options: { reducedMotion: 'reduce' } }, firstHand],
  };
  const wanted = (name) => !only || only === name;
  if (wanted('hand')) await Promise.all(parsed.map(({ size: s, ...at }) => part(s, () => scene(browser, at), firstHand(s))));
  if (wanted('second')) await Promise.all(parsed.map(({ size: s, ...at }) => part(`${s} second`, () => scene(browser, { ...at, ...chosen, stored: { hands: 1, seen: ['hello', 'cards', 'fold', 'call', 'check', 'win', 'here'] } }), secondHand(`${s} second`))));
  if (wanted('colors')) await Promise.all(parsed.map(({ size: s, ...at }) => part(`${s} colors`, () => scene(browser, { ...at, stored: { hands: 10 } }), colors(`${s} colors`))));
  await Promise.all([
    ...Object.entries(scenes).filter(([name]) => wanted(name)).map(([name, [at, steps]]) => part(`${size} ${name}`, () => scene(browser, at), steps(`${size} ${name}`))),
    ...(wanted('intro') ? [introRound(browser, `${size} intro`, o.w, o.h)] : []),
  ]);
} finally {
  await browser.close();
}
console.log(fails.length ? `FAIL ${fails.length}: ${fails.join(' | ')}` : 'PASS floppy');
process.exit(fails.length ? 1 : 0);
