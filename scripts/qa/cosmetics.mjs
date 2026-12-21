/**
 * Cosmetics round 2 end to end: Atelier (sets, chip sets, win moments, season lock, "others subtle" switch) and a
 * heads-up table where both players wear chip sets and win moments. Checks: chip sets on stacks, bets and seat
 * flights while the pot and pot flights stay neutral; Sora's sakura wind and the hero's ink ensō mount on a win.
 *   node scripts/qa/cosmetics.mjs [WxH,...] [tag]
 */
import fs from 'node:fs';
import path from 'node:path';
import { launch, openPage, MockRoom, BASE, OUT as QA_OUT, riggedDeck, defaultPolicy, settle } from './harness.mjs';

const OUT = path.join(QA_OUT, process.argv[3] ?? 'cosmetics');
fs.mkdirSync(OUT, { recursive: true });
const fails = []; const check = (ok, m) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${m}`); if (!ok) fails.push(m); };
const browser = await launch();
const sizes = (process.argv[2] ?? '1440x900').split(',').map((s) => s.split('x').map(Number));
const HERO = { chips: 'chips_copper_ivory', win: 'win_ink_stroke', deck: 'deck_kitsune', frame: 'frame_vermilion' };
const SORA = { chips: 'chips_pearl', win: 'win_sakura_wind', deck: 'deck_asanoha', frame: 'frame_copper' };

for (const [w, h] of sizes) {
  const id = `${w}x${h}`;
  // ---------- Atelier ----------
  {
    const page = await openPage(browser, { w, h });
    await page.addInitScript(() => localStorage.setItem('kyoto_lobby_mode', 'shop'));
    await page.goto(`${BASE}/`);
    await page.waitForSelector('[data-qa="shop"]', { timeout: 15000 });
    await settle(page, 800);
    for (const [sel, tag] of [['[data-qa="equip-deck-deck_kitsune"]', 'decks'], ['[data-qa="equip-chips-chips_pearl"]', 'chips'], ['[data-qa="equip-win-win_ink_stroke"]', 'wins'], ['[data-qa="shop-sets"]', 'sets'], ['[data-qa="season-note"]', 'season']]) {
      await page.locator(sel).first().scrollIntoViewIfNeeded();
      await page.waitForTimeout(250);
      await page.screenshot({ path: `${OUT}/atelier-${id}-${tag}.png` });
    }
    await page.locator('[data-qa="set-wear-set_kitsune"]').click();
    await page.waitForTimeout(200);
    const lo = JSON.parse(await page.evaluate(() => localStorage.getItem('pokerclub:loadout')));
    check(lo.deck === 'deck_kitsune' && lo.frame === 'frame_vermilion' && lo.emotes?.[0] === 'fox_smirk', `${id} Kitsune set worn ${JSON.stringify(lo)}`);
    if (Date.now() < Date.UTC(2027, 3, 1)) {
      const sakura = page.locator('[data-qa="set-wear-set_sakura"]');
      check((await sakura.isDisabled()) && /Ab April/.test((await sakura.textContent()) ?? ''), `${id} Sakura set waits for season 2: "${await sakura.textContent()}"`);
    }
    const label = await page.locator('[data-qa="set-wear-set_kitsune"]').textContent();
    check(/4 angelegt, 1 folgen/.test(label ?? ''), `${id} set note "${label}"`);
    await page.locator('[data-qa="shop-sets"]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}/atelier-${id}-sets-worn.png` });
    await page.locator('[data-qa="equip-chips-chips_copper_ivory"]').click();
    await page.locator('[data-qa="equip-win-win_sakura_wind"]').click();
    const lo2 = JSON.parse(await page.evaluate(() => localStorage.getItem('pokerclub:loadout')));
    check(lo2.chips === 'chips_copper_ivory' && lo2.win === 'win_sakura_wind', `${id} chips + win worn`);
    const sw = page.locator('.lc-switch-row [role="switch"]');
    await sw.click();
    check((await page.evaluate(() => localStorage.getItem('pokerclub:fx-others'))) === 'subtle', `${id} others-fx switch stores subtle`);
    await sw.click();
    const yuki = await page.locator('[data-qa="equip-deck-deck_yuki"]').textContent();
    // Season 1 starts 2027-01-01 (UTC); until then the Yuki card back waits for it.
    if (Date.now() < Date.UTC(2027, 0, 1)) check(/Ab Januar/.test(yuki ?? ''), `${id} Yuki waits for the season: "${yuki}"`);
    if (w > 900) {
      const ex = page.locator('[data-qa="equip-win-win_sakura_wind"] .lc-exhibit');
      await ex.scrollIntoViewIfNeeded();
      await ex.hover();
      for (const t of [250, 600, 1000]) { await page.waitForTimeout(t === 250 ? 250 : t - (t === 600 ? 250 : 600)); await page.screenshot({ path: `${OUT}/atelier-${id}-hover-sakura-${t}.png` }); }
      const ex2 = page.locator('[data-qa="equip-win-win_ink_stroke"] .lc-exhibit');
      await ex2.hover();
      await page.waitForTimeout(350);
      await page.screenshot({ path: `${OUT}/atelier-${id}-hover-ink-350.png` });
    }
    check(page.errors.length === 0, `${id} atelier no page errors ${page.errors.slice(0, 3)}`);
    await page.context().close();
  }

  // ---------- Table: heads-up, Sora wins hand 1 at the showdown, hero wins hand 2 ----------
  const d1 = riggedDeck([['3H', 'KS'], ['8D', '7H']], ['3C', 'JH', '6S', '5S', 'KC']);
  const d2 = riggedDeck([['AS', 'AD'], ['7C', '2D']], ['3C', 'JH', '6S', '5S', '9C']);
  const room = await new MockRoom({ seats: 2, sb: 10, bb: 20, stack: 2000, names: ['Sora'], decks: [d1, d2], timings: { autoStartDelayMs: 60000 } }).init();
  const page = await openPage(browser, { w, h });
  await room.attach(page);
  await page.goto(`${BASE}/room/CLUB-QA234`);
  await page.waitForFunction(() => !!document.querySelector('[data-qa="seat"], .kyoto-stage'), null, { timeout: 15000 });
  await room.table.handleMessage('npc-1', { type: 'noop' }).catch(() => {});
  room.npc.set('npc-1', { seatIndex: 1, state: null });
  await room.table.connect('npc-1', {});
  await room.table.handleMessage('npc-1', { type: 'seat:join', seatIndex: 1, name: 'Sora', loadout: SORA });
  await room.table.handleMessage(room.pageConnId, { type: 'seat:join', seatIndex: 0, name: 'Hero', loadout: HERO });
  await page.evaluate(() => {
    window.__fl = { skinned: new Set(), potSkinned: 0, flights: 0 };
    new MutationObserver(() => {
      for (const f of document.querySelectorAll('.kyoto-flight')) {
        if (f.__seen) continue; f.__seen = true; window.__fl.flights++;
        for (const i of f.querySelectorAll('.kyoto-chip-skin')) window.__fl.skinned.add(new URL(i.src).pathname);
        window.__fl.potSkinned += f.querySelectorAll('[data-chips="centerPot"] .kyoto-chip-skin').length;
      }
    }).observe(document.body, { subtree: true, childList: true });
  });
  await room.start();
  await settle(page, 1500);
  const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  const press = async (sel) => { const b = page.locator(sel).first(); await b.waitFor({ timeout: 5000 }); if (coarse) await b.tap(); else await b.click(); };
  const skins = await page.evaluate(() => ({
    all: document.querySelectorAll('.kyoto-chip-skin').length,
    pot: document.querySelectorAll('[data-chips="centerPot"] .kyoto-chip-skin').length,
    srcs: [...new Set([...document.querySelectorAll('.kyoto-chip-skin')].map((i) => new URL(i.src).pathname))],
  }));
  check(skins.all > 0 && skins.pot === 0 && skins.srcs.length === 2, `${id} chip sets on stacks/bets, pot neutral ${JSON.stringify(skins)}`);
  await page.screenshot({ path: `${OUT}/table-${id}-preflop.png` });

  async function playToShowdown(tag, riverBet) {
    const policy = (st, seat) => (riverBet && st.street === 'river' && st.currentHighBet === 0 ? ['bet', 20] : defaultPolicy(st, seat));
    for (let k = 0; k < 10; k++) {
      const st = await room.runTo(0, policy);
      if (st.street === 'showdown' || st.street === 'waiting' || st.activeSeatIndex === null) break;
      await settle(page, 900);
      const can = await page.locator('[data-action="check"]').count();
      const last = st.street === 'river';
      if (last) await page.evaluate(() => { window.__wm = []; const t0 = performance.now(); const tick = () => { const el = document.querySelector('[data-qa="win-moment"]'); if (el) window.__wm.push(Math.round(performance.now() - t0)); if (performance.now() - t0 < 9000) requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
      await press(can ? '[data-action="check"]' : '[data-action="call"]');
      if (last) {
        // Burst until the win moment mounts, then frames through its 1.5 s.
        const t0 = Date.now();
        while (Date.now() - t0 < 9000 && !(await page.locator('[data-qa="win-moment"]').count())) { await room.runTo(0, policy); await page.waitForTimeout(60); }
        const found = await page.locator('[data-qa="win-moment"]').count();
        check(found > 0, `${id} ${tag}: win moment mounted after ${Date.now() - t0} ms`);
        for (const t of [150, 450, 800, 1200]) { await page.waitForTimeout(t === 150 ? 150 : t - [150, 450, 800, 1200][[150, 450, 800, 1200].indexOf(t) - 1]); await page.screenshot({ path: `${OUT}/table-${id}-${tag}-${t}.png` }); }
        return page.evaluate(() => [...document.querySelectorAll('[data-qa="win-moment"]')].map((e) => e.getAttribute('data-effect')));
      }
    }
    return [];
  }
  const e1 = await playToShowdown('sora-wins', true);
  check(e1.includes('win_sakura_wind'), `${id} Sora's sakura wind plays ${e1}`);
  const fl = await page.evaluate(() => ({ flights: window.__fl.flights, skinned: [...window.__fl.skinned], potSkinned: window.__fl.potSkinned }));
  check(fl.skinned.some((s) => s.includes('skin-pearl')) && fl.potSkinned === 0, `${id} flights carry the seat's chip set, pot flights neutral ${JSON.stringify(fl)}`);
  await page.waitForTimeout(4500);
  if (room.state().street === 'waiting' || room.state().street === 'showdown') await room.start().catch(() => {});
  await settle(page, 1500);
  const e2 = await playToShowdown('hero-wins', false);
  check(e2.includes('win_ink_stroke'), `${id} hero's ink ensō plays ${e2}`);
  check(page.errors.length === 0, `${id} table no page errors ${page.errors.slice(0, 3)}`);
  await page.context().close();
}
await browser.close();
process.exit(fails.length ? 1 : 0);
