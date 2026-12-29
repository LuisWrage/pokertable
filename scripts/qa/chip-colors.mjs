/**
 * Chips keep their colour from the stack to the pot, and everybody plays with their own chip set (rendered table, real hands).
 *   node scripts/qa/chip-colors.mjs [WxH,...] [hands] [SB/BB]
 * The page clock is stepped, every display frame is read. Checked:
 *   - only the table's own chip values are on the cloth (5/10: 5, 25, 100, 500), one picture per value
 *   - a pile in flight never swaps a colour, and it lands on a pile that has all of its colours
 *   - what is swept into the pot is in the pot afterwards: the pot never gains a colour nobody bet and loses none
 *   - the pile in the middle is there until its chips fly to the winner
 *   - stacks and bets wear the chip set of their player, no pile mixes two sets, for a player and for a watcher
 *   - the pot wears the set of whoever has put in the most (the raiser before the callers) once the sweep has landed
 */
import { launch, openPage, MockRoom, BASE, shot } from './harness.mjs';

const sizes = (process.argv[2] ?? '393x852,1366x768').split(',').map((s) => s.split('x').map(Number));
const hands = Number(process.argv[3] ?? 4);
const [sb, bb] = (process.argv[4] ?? '5/10').split('/').map(Number);
const FRAME = 32;
const SETS = ['chips_pearl', undefined, 'chips_sumi_lacquer', 'chips_snow', undefined, 'chips_copper_ivory'];
const VALUES = [1, 5, 25, 100, 500, 1000];
const table = (() => {
  const from = VALUES.findLastIndex((d) => sb % d === 0 && bb % d === 0);
  return VALUES.slice(from, from + 4);
})();
const fails = [];

/** Seeded so that every run plays the same hands. */
const rng = (a) => () => {
  a = (a * 1103515245 + 12345) & 0x7fffffff;
  return a / 0x7fffffff;
};

async function run(browser, w, h, heroSet, watch) {
  const id = `${w}x${h} ${watch ? 'watcher' : heroSet ?? 'neutral'}`;
  const setOf = (i) => (i === 0 ? heroSet : SETS[i % SETS.length]) ?? null;
  const bad = new Map();
  const check = (ok, what, detail) => {
    if (!ok) bad.set(what, [...(bad.get(what) ?? []), detail]);
    else if (!bad.has(what)) bad.set(what, []);
  };
  const patch = (st) => {
    st.seats.forEach((s, i) => { if (s) s.chips = setOf(i) ?? undefined; });
    return st;
  };
  const room = await new MockRoom({ seats: 6, sb, bb, stack: bb * 100, frozen: false, patch, timings: { showdownHoldMs: 1500, showWindowMs: 1500, autoStartDelayMs: 600 } }).init();
  const page = await openPage(browser, { w, h, dpr: 1, floppy: 'off' }); // he moves with the engine that is taken away below
  await page.addInitScript(() => { delete Element.prototype.animate; });
  await page.clock.install({ time: Date.now() });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForFunction(() => !!document.querySelector('.kyoto-stage:not([data-bare])'), null, { timeout: 15000 });
  if (watch) await room.fill(-1, 6);
  else {
    await room.fill(0);
    await room.seatHero(0);
  }
  await room.start();
  await page.waitForTimeout(400);
  await page.clock.pauseAt(Date.now() + 3000);
  await page.clock.runFor(800);

  const probe = () => page.evaluate(() => {
    const ids = (window.__ids ??= new WeakMap());
    const idOf = (el) => { if (!ids.has(el)) ids.set(el, (window.__n = (window.__n ?? 0) + 1)); return ids.get(el); };
    const valueOf = (disc) => /clay-(\d+)/.exec(disc.querySelector('img').src)?.[1] ?? '?';
    const chips = (el) => {
      const n = {};
      for (const d of el.querySelectorAll('.kyoto-chip-disc')) n[valueOf(d)] = (n[valueOf(d)] ?? 0) + 1;
      return n;
    };
    const stage = document.querySelector('.kyoto-stage');
    const piles = (sel) => [...stage.querySelectorAll(sel)].map((el) => ({ id: idOf(el), kind: el.querySelector('[data-chips]')?.dataset.chips, landed: el.classList.contains('is-landed'), under: el.classList.contains('is-under'), chips: chips(el) }));
    const pot = [...stage.querySelectorAll('.pt-at [data-chips="centerPot"]')].map(chips)[0] ?? {};
    const skinOf = (el) => el?.dataset.skin ?? null;
    const values = [...new Set([...stage.querySelectorAll('.kyoto-chip-disc')].map(valueOf))];
    // A pile drawn otherwise than it says: a chip without the layer of the pile's set, or with another one.
    const mixed = [...stage.querySelectorAll('[data-chips]')].filter((el) => {
      const file = skinOf(el) && `skin-${skinOf(el).replace('chips_', '').replaceAll('_', '-')}.svg`;
      return [...el.querySelectorAll('.kyoto-chip-disc')].some((d) => (d.querySelector('.kyoto-chip-skin')?.src.split('/').pop() ?? null) !== file);
    }).map((el) => `${el.dataset.chips} ${skinOf(el)}`);
    return {
      flights: piles('.kyoto-flight'), pot,
      bets: [...stage.querySelectorAll('.kyoto-z-bet [data-chips="streetBet"]')].map(chips),
      stacks: [...stage.querySelectorAll('.kyoto-z-stack [data-chips="playerStack"]')].map(chips),
      values, mixed,
      stackSkins: [...stage.querySelectorAll('.kyoto-z-stack [data-chips="playerStack"]')].map(skinOf),
      betSkins: [...stage.querySelectorAll('.kyoto-z-bet[data-bet-seat]')].map((el) => [Number(el.dataset.betSeat), skinOf(el.querySelector('[data-chips]'))]),
      potSkin: skinOf(stage.querySelector('.pt-at [data-chips="centerPot"]')),
    };
  });
  const keys = (c) => Object.keys(c).map(Number).sort((a, b) => a - b);

  const rand = rng(20261221);
  const policy = (st, seat) => {
    const r = rand();
    const top = seat.currentBet + seat.stack;
    if (r < 0.02) return ['allin'];
    if (r < 0.32 && top > st.minRaiseTo) return [st.currentHighBet > 0 ? 'raise' : 'bet', Math.min(top, st.minRaiseTo + Math.floor(rand() * 9) * sb)];
    if (st.currentHighBet > seat.currentBet) return r < 0.42 ? ['fold'] : ['call'];
    return ['check'];
  };

  const keysOf = Object.keys;
  let lead = { seat: null, amount: 0 };
  /** Leader at the last sweep. */
  let potLead = null;
  let potsRead = 0;
  const follow = (st) => st.seats.forEach((s, i) => { if (s && s.totalCommitted > lead.amount) lead = { seat: i, amount: s.totalCommitted }; });
  let last = null;
  let sweeps = 0;
  let shots = 0;
  let hand = room.state().handId;
  let played = 0;
  let swept = new Set();
  let paid = false;
  const seenFlights = new Map();
  for (let step = 0; step < 160 && played < hands; step++) {
    const st = room.state();
    if (st.handId !== hand) { hand = st.handId; played++; last = null; paid = false; swept = new Set(); seenFlights.clear(); lead = { seat: null, amount: 0 }; potLead = null; }
    follow(st);
    const a = st.activeSeatIndex;
    let frames = 14;
    if (a === null) {
      frames = 50;
      await page.waitForTimeout(300);
    } else {
      const [action, amount] = policy(st, st.seats[a]);
      const msg = { type: 'game:action', handId: st.handId, actionSeq: st.actionSeq, action, ...(amount !== undefined ? { amount } : {}) };
      await room.table.handleMessage(a === 0 && !watch ? room.pageConnId : `npc-${a}`, msg);
      follow(room.state());
      if (room.state().street !== st.street) { frames = 48; potLead = lead.seat; }
    }
    await new Promise((r) => setTimeout(r, 25));
    for (let i = 0; i < frames; i++) {
      await page.clock.runFor(FRAME);
      const f = await probe();
      const at = `${st.street}#${step}.${i}`;
      for (const d of f.values) check(table.includes(Number(d)), 'only the table\'s chip values', `${at} value ${d}`);
      check(f.mixed.length === 0, 'every pile wears one chip set', `${at} ${f.mixed}`);
      for (const [seat, skin] of f.betSkins) check(skin === setOf(seat), 'a bet wears the set of its player', `${at} seat ${seat}: ${skin}`);
      const stacks = f.stackSkins.map(String).sort().join();
      if (f.stackSkins.length === 6) check(stacks === [0, 1, 2, 3, 4, 5].map((s) => String(setOf(s))).sort().join(), 'six stacks wear the sets of their players', `${at} ${stacks}`);
      if (i === frames - 1 && frames === 48 && potLead !== null && room.state().handId === hand && keysOf(f.pot).length) {
        potsRead++;
        check(f.potSkin === setOf(potLead), 'the pot wears the set of whoever put in the most', `${at} ${f.potSkin}, seat ${potLead} wears ${setOf(potLead)}`);
      }
      for (const x of f.flights) {
        const was = seenFlights.get(x.id);
        if (was) check(keys(was).every((d) => x.chips[d] >= 1), 'a flying pile keeps its colours', `${at} ${JSON.stringify(was)} -> ${JSON.stringify(x.chips)}`);
        seenFlights.set(x.id, x.chips);
        if (x.landed && x.kind === 'streetBet') {
          const homes = [f.pot, ...f.bets];
          const waiting = f.flights.filter((y) => y.landed || y.id === x.id).length > 0 && keys(f.pot).length === 0;
          check(waiting || homes.some((p) => keys(x.chips).every((d) => p[d])), 'it lands on a pile with all of its colours', `${at} ${JSON.stringify(x.chips)} on ${JSON.stringify(homes)}`);
        }
      }
      // Bets that lie on the cloth are what the next sweep may bring.
      for (const b of f.bets) for (const d of keys(b)) swept.add(d);
      for (const x of f.flights) if (x.kind === 'streetBet') for (const d of keys(x.chips)) swept.add(d);
      const now = keys(f.pot);
      // The room runs in real time, the page in stepped time: a hand the room has already left proves nothing.
      if (last?.length && last.hand === hand && room.state().handId === hand && now.length === 0) {
        paid ||= f.flights.some((x) => x.kind === 'centerPot');
        check(paid, 'the pot lies there until it flies to the winner', at);
      }
      if (now.length) {
        check(now.every((d) => swept.has(d)), 'the pot holds only colours that were bet', `${at} pot ${now} / bet ${[...swept]}`);
        if (last?.length && last.hand === hand) check(last.every((d) => now.includes(d)), 'the pot never loses a colour', `${at} ${last} -> ${now}`);
        if (!last || last.join() !== now.join()) sweeps++;
        last = Object.assign([...now], { hand });
        if (shots < 3 && now.length >= 3) { shots++; await shot(page, `chip-colors/${w}x${h}-${watch ? 'watcher' : heroSet ?? 'neutral'}-${shots}`); }
      }
    }
  }
  check(potsRead > 0, 'pots with a known leader seen', `${potsRead}`);
  check(sweeps >= hands, 'enough pots seen', `${sweeps}`);
  check(page.errors.length === 0, 'no page errors', page.errors.slice(0, 2).join(' | '));
  for (const [what, list] of bad) {
    console.log(`${list.length ? 'FAIL' : 'ok  '} ${id} ${what}${list.length ? ` (${list.length}x) ${list.slice(0, 3).join(' ; ')}` : ''}`);
    if (list.length) fails.push(`${id} ${what}`);
  }
  await page.context().close();
}

const browser = await launch();
const jobs = sizes.flatMap(([w, h]) => [[undefined, false], ['chips_copper_ivory', false], ['chips_copper_ivory', true]].map((look) => [w, h, ...look]));
await Promise.all([0, 1, 2].map(async () => {
  for (let j = jobs.shift(); j; j = jobs.shift()) await run(browser, ...j).catch((e) => { fails.push(`${j.join(' ')} ${e.message}`); console.log(`FAIL ${j.join(' ')} ${e.stack}`); });
}));
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED\n${fails.join('\n')}` : '\nall ok');
process.exit(fails.length ? 1 : 0);
