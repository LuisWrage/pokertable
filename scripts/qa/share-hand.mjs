/**
 * Sharing a hand and watching it again. At the table: the button comes with the result, the window leaves the cards and the
 * status line free, the own cards stay out unless they are wanted. On its page the hand plays to the end, can be entered at
 * every street, takes a sticker and can be deleted by its guest.
 *   node scripts/qa/share-hand.mjs [WxH,...]
 */
import { launch, openPage, MockRoom, BASE, SHARED_ID, riggedDeck, defaultPolicy, settle, shot } from './harness.mjs';

const sizes = (process.argv[2] ?? '393x852,844x390,1440x900').split(',').map((s) => s.split('x').map(Number));
let failed = 0;
const check = (ok, what) => {
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
};
/** Buttons under `scope` that a finger would miss, and texts that run out of their box or off the screen. */
const cramped = ([scope, least]) => [...document.querySelectorAll(`${scope} button, ${scope} a, ${scope} p`)].flatMap((el) => {
  const r = el.getBoundingClientRect();
  const name = el.dataset.qa ?? el.textContent;
  const out = [];
  if (el.matches('button:not([role="switch"]), a') && (r.width < least - 0.5 || r.height < least - 0.5)) out.push(`${name} is ${Math.round(r.width)}x${Math.round(r.height)}`);
  if (r.left < 0 || r.top < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5) out.push(`${name} leaves the screen`);
  if (el.scrollWidth > el.clientWidth + 1) out.push(`${name} is cut`);
  return out;
});
/** What the replay's own buttons lie on. */
const covers = () => {
  const dock = document.querySelector('[data-qa="replay-dock"]').getBoundingClientRect();
  return [...document.querySelectorAll('[data-qa="seat"], .kyoto-pcard')].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && Math.min(r.right, dock.right) - Math.max(r.left, dock.left) > 1 && Math.min(r.bottom, dock.bottom) - Math.max(r.top, dock.top) > 1;
  }).length;
};

/** What the open window hides of the things a player needs: own cards, what the win shows there, buttons, the status line. */
const hides = () => {
  const w = document.querySelector('[data-qa="share-window"]').getBoundingClientRect();
  const needed = { 'own cards': '[data-hero-cards] .kyoto-pcard, .pt-cards--hero .kyoto-pcard', 'the win': '.is-hero .kyoto-win-rim, [data-qa="hero-win-plus"]', 'its button': '[data-qa="share-hand"]', 'the status line': '.kyoto-turn-text' };
  return Object.entries(needed).filter(([, selector]) => [...document.querySelectorAll(selector)].some((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && Math.min(r.right, w.right) - Math.max(r.left, w.left) > 1 && Math.min(r.bottom, w.bottom) - Math.max(r.top, w.top) > 1;
  })).map(([name]) => name);
};

/** `hidden`: the hero holds four sixes and nobody pays to see them. Otherwise the hero takes a big pot with a flush. */
/** The page without a server behind it: nobody is signed in. */
const noServer = (page) => page.route(/\/api\/(account|challenges|social|friends)/, (r) => r.fulfill({ status: 404, json: { error: 'ACCOUNTS_OFF' } }));

/** Somebody else opens the link: the hand waits at the biggest decision, asks, and only the end tells how it went. */
async function askFriend(browser, { w, h, hand, what, id }) {
  const page = await openPage(browser, { w, h, dpr: w > 1000 ? 1 : 2 });
  await noServer(page);
  await page.route('**/api/hands/**', (route) => route.fulfill({ json: hand }));
  await page.goto(`${BASE}/hand/${SHARED_ID}`);
  const dock = page.locator('[data-qa="replay-dock"] .replay-sentence');
  await dock.waitFor();
  check((await dock.textContent()) === 'Luis spielt diese Hand. Gleich entscheidest du.', `${what}: a friend is not told the end`);
  await page.click('[data-qa="replay-river"]');
  await page.waitForSelector('[data-qa="replay-question"]', { timeout: 15000 });
  await settle(page, 900);
  await shot(page, `share-hand/${id}-question`);
  const narrow = await page.evaluate(cramped, ['[data-qa="replay-question"]', 43]);
  check(narrow.length === 0, `${what}: the question has room ${narrow.join(', ')}`);
  await page.locator('[data-qa^="choice-"]').first().click();
  check(/^(Du: .+ Luis: .+|.+ Das hat Luis auch gemacht)\.$/.test(await dock.textContent()), `${what}: "${await dock.textContent()}"`);
  await settle(page, 300);
  await shot(page, `share-hand/${id}-answered`);
  await page.waitForFunction((end) => document.querySelector('.replay-sentence')?.textContent === end, hand.sentence, { timeout: 20000 });
  check(true, `${what}: the end tells the rest`);
  await page.context().close();
}

async function playHand(browser, w, h, hidden) {
  const deck = riggedDeck([['KS', 'KC'], ['8H', '8C'], ['JS', 'TC'], ['5C', '7C'], ['4S', '3S'], hidden ? ['6H', '6S'] : ['AD', '9D']], ['KD', '6D', hidden ? '6C' : '4H', 'TS', '2D']);
  const room = await new MockRoom({ seats: 6, decks: [deck], timings: { showdownHoldMs: 60000, showWindowMs: 60000 } }).init();
  const page = await openPage(browser, { w, h, dpr: w > 1000 ? 1 : 2 });
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  await page.addInitScript(() => { delete Navigator.prototype.share; });
  await noServer(page);
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForSelector('[data-qa="seat"], [data-qa="portrait-table"], .kyoto-stage');
  await room.fill(0);
  await room.seatHero(0, 'Luis');
  await room.start();
  const others = (st, seat) => {
    if (st.street === 'preflop' && seat.seatIndex > 2 && seat.currentBet < st.currentHighBet) return ['fold'];
    return hidden && st.street === 'river' && st.currentHighBet > 0 ? ['fold'] : defaultPolicy(st, seat);
  };
  for (let k = 0; k < 40 && room.state().activeSeatIndex !== null; k++) {
    const st = await room.runTo(0, others);
    if (st.activeSeatIndex !== 0) break;
    const amount = { flop: 40, turn: 110, river: 300 }[st.street];
    await room.table.handleMessage(room.pageConnId, { type: 'game:action', handId: st.handId, actionSeq: st.actionSeq, ...(amount ? { action: 'bet', amount } : { action: defaultPolicy(st, st.seats[0])[0] }) });
  }
  await page.waitForSelector('[data-qa="share-hand"]', { timeout: 20000 });
  await settle(page, 1600);
  return { room, page };
}

const browser = await launch();
async function run([w, h], hidden) {
  const id = `${w}x${h}`;
  const { room, page: at } = await playHand(browser, w, h, hidden);
  let page = at;
  const what = `${id} ${hidden ? 'hidden' : 'flush'}`;
  const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  const press = async (selector) => { const el = page.locator(selector).first(); await (touch ? el.tap() : el.click()); };
  await shot(page, `share-hand/${id}-${hidden ? 'hidden' : 'flush'}-table`);
  const tight = await page.evaluate(cramped, ['.after-hand', touch ? 44 : 32]);
  check(tight.length === 0, `${what}: the buttons after the hand have room ${tight.join(', ')}`);
  await press('[data-qa="share-hand"]');
  await page.waitForSelector('[data-qa="share-window"].is-placed');
  const open = await page.locator('[data-qa="share-sentence"]').textContent();
  check((await page.locator('[data-qa="share-window"] [role="switch"]').count()) === (hidden ? 1 : 0), `${what}: own cards are only asked for while they are hidden`);
  if (hidden) {
    await press('[data-qa="share-window"] [role="switch"]');
    check((await page.locator('[data-qa="share-sentence"]').textContent()) !== open, `${what}: with the own cards the sentence says more`);
  }
  await page.waitForTimeout(300);
  await shot(page, `share-hand/${id}-${hidden ? 'hidden' : 'flush'}-window`);
  const under = await page.evaluate(hides);
  check(under.length === 0, `${what}: the window leaves free what a player needs ${under.join(', ')}`);
  const small = await page.evaluate(cramped, ['[data-qa="share-window"]', touch ? 40 : 32]);
  check(small.length === 0, `${what}: the window has room ${small.join(', ')}`);
  await press('[data-qa="share-link"]');
  await page.waitForSelector('[data-qa="share-watch"]');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  check(link === `${new URL(page.url()).origin}/hand/${SHARED_ID}`, `${what}: the link is copied`);
  check(room.shared.seats[0].cards?.length === 2, `${what}: the replay holds the cards that were chosen`);
  await press('[data-qa="share-window"] [aria-label="Schließen"]');
  check(!page.errors.filter((e) => !/404/.test(e)).length, `${what}: no page errors ${page.errors[0] ?? ''}`);

  // Every hand can be shared later from the menu.
  await press('[data-qa="menu"], [aria-label="Menü öffnen"]');
  await page.locator('[data-qa="played-hands"] button').first().waitFor();
  await settle(page, 500);
  await press('[data-qa="played-hands"] button');
  await page.locator('[data-qa="played-hands"] [data-qa="share-link"]').scrollIntoViewIfNeeded();
  await settle(page, 300);
  await shot(page, `share-hand/${id}-${hidden ? 'hidden' : 'flush'}-list`);
  check((await page.locator('[data-qa="played-hands"] li').count()) === 1, `${what}: the hand stands in the menu`);

  // The page of the hand, with a clock that runs and the guest's key from the table.
  const key = await page.evaluate(() => localStorage.getItem('pokerclub:shared-hands'));
  await page.context().close();
  page = await openPage(browser, { w, h, dpr: w > 1000 ? 1 : 2 });
  await page.addInitScript((kept) => localStorage.setItem('pokerclub:shared-hands', kept), key);
  await noServer(page);
  let hand = { id: SHARED_ID, sentence: open, replay: room.shared, stickers: [], mySticker: null, mine: false };
  let gone = false;
  await page.route('**/api/hands/**', async (route) => {
    const { sticker } = route.request().method() === 'POST' ? route.request().postDataJSON() : {};
    if (route.request().method() === 'DELETE') gone = true;
    if (gone) return route.fulfill(route.request().method() === 'DELETE' ? { json: { ok: true } } : { status: 410, json: { error: 'GONE' } });
    if (sticker) hand = { ...hand, stickers: [{ id: sticker, count: 3 }, { id: 'cool', count: 1 }], mySticker: sticker };
    return route.fulfill({ json: hand });
  });
  await page.goto(`${BASE}/hand/${SHARED_ID}`);
  await page.waitForSelector('[data-qa="replay-dock"]');
  await settle(page, 1500);
  await shot(page, `share-hand/${id}-${hidden ? 'hidden' : 'flush'}-replay`);
  const narrow = await page.evaluate(cramped, ['[data-qa="replay-dock"]', touch ? 43 : 32]);
  check(narrow.length === 0, `${what}: the replay's buttons have room ${narrow.join(', ')}`);
  check((await page.evaluate(covers)) === 0, `${what}: they cover no stool and no card`);
  if (!hidden) await askFriend(browser, { w, h, hand, what, id });
  await press('[data-qa="replay-river"]');
  await settle(page, 900);
  await press('[data-qa="replay-toggle"]');
  await page.waitForTimeout(700);
  check((await page.locator('[data-qa="replay-river"].is-active').count()) === 1, `${what}: jumps to the river and stands still`);
  await press('[data-qa="replay-end"]');
  await page.waitForSelector('[data-qa="winner-line"]', { timeout: 15000 });
  await settle(page, 2500);
  await shot(page, `share-hand/${id}-${hidden ? 'hidden' : 'flush'}-end`);
  await press('[data-qa="replay-stickers"]');
  await page.waitForTimeout(200);
  await shot(page, `share-hand/${id}-${hidden ? 'hidden' : 'flush'}-picks`);
  await press('[data-qa="replay-sticker-laugh"]');
  await page.waitForFunction(() => document.querySelectorAll('[data-qa="replay-stickers"] img').length === 2);
  check(true, `${what}: a sticker lands on the hand`);
  await press('[data-qa="replay-toggle"]');
  await page.waitForTimeout(900);
  check((await page.locator('[data-qa="replay-preflop"].is-active').count()) === 1, `${what}: starts again from the deal`);
  await press('[data-qa="replay-delete"]');
  await press('[data-qa="replay-delete-confirm"]');
  await page.waitForSelector('text=Diese Hand gibt es nicht mehr');
  check(!page.errors.filter((e) => !/404|410/.test(e)).length, `${what}: no page errors in the replay ${page.errors[0] ?? ''}`);
  await page.context().close();
}
await Promise.all(sizes.flatMap((size) => [run(size, false), run(size, true)]));
await browser.close();
console.log(failed ? `\n${failed} FAILED` : '\nall good');
process.exit(failed ? 1 : 0);
