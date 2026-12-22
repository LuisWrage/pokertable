/** Local-only UI regression. QA_DIST=... node scripts/qa/casual-2c.mjs */
import assert from 'node:assert/strict';
import { BASE, MockRoom, heroTurnScene, launch, openPage, settle, shot } from './harness.mjs';
if (!process.env.QA_DIST) throw Error('Set QA_DIST to the built dist directory');
// Desktop/landscape menus stay in the DOM at opacity 0 when closed, so Playwright's isVisible() is not enough.
const stickersOpen = p => p.evaluate(() => [...document.querySelectorAll('[data-qa="sticker-circle"]')].some(b => {
  const menu = b.closest('.kyoto-sticker-menu');
  if (menu && !menu.classList.contains('is-open')) return false;
  const r = b.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(b).visibility !== 'hidden';
}));
const sizes = ['375x667','667x375','393x852','852x393','402x874','874x402','440x956','956x440','1440x900'];
const browser = await launch();
try {
  for (const id of sizes) {
    const [w,h] = id.split('x').map(Number);
    const page = await openPage(browser,{w,h,dpr:1});
    const qa = k => page.locator('[data-qa="'+k+'"]');
    const code = 'CASUAL-A1B2C3D4';
    const room = await new MockRoom({roomCode:code, frozen:false, timings:{botThinkMs:3000}}).init();
    try {
      await room.attach(page);
      await page.addInitScript(()=>localStorage.setItem('pokerclub:name','Pia'));
      const requests=[];
      await page.route('**/api/match/watch', route=>{
        const body = route.request().postDataJSON();
        requests.push(body);
        return route.fulfill({ json:{roomCode:body.exclude ? 'CASUAL-B1B2C3D4' : code} });
      });
      await page.goto(BASE+'/');
      await settle(page,1000);
      await qa('casual-create-open').waitFor();
      await shot(page,'2c/'+id+'-menu');
      await qa('casual-public').click();
      await qa('watch-controls').waitFor();
      await settle(page);
      for(const key of ['casual-play','next-table']) {
        const box=await qa(key).boundingBox();
        assert(box && box.x>=0 && box.y>=0 && box.x+box.width<=w+1 && box.y+box.height<=h+1 && box.height>=44, id+' '+key);
      }
      assert.equal(room.sent.filter(m=>m.type==='seat:join').length,0);
      await shot(page,'2c/'+id+'-watch');
      if(w>h) {
        await qa('next-table').click();
        await page.waitForURL('**/room/CASUAL-B1B2C3D4');
        assert.equal(requests[1].exclude,code);
      } else {
        await qa('casual-play').click();
        await page.locator('.kyoto-seat.is-hero').first().waitFor();
        assert.equal(room.sent.filter(m=>m.type==='seat:join').length,1);
      }
    } finally { await page.context().close(); room.table.dispose(); }
    const scene=await heroTurnScene(browser,{w,h,dpr:1});
    try {
      const p=scene.page, mock=scene.room;
      const trigger=p.locator('[data-qa="sticker-trigger"]');
      const sticker=p.locator('[data-qa="sticker-circle"]').first();
      mock.patch=s=>({...s, activeSeatIndex:1, actionSeq:s.actionSeq+1});
      mock.resend();
      await settle(p);
      await ((await trigger.isVisible()) ? trigger : p.locator('.kyoto-seat.is-hero').first()).click();
      await sticker.waitFor();
      mock.patch=s=>({...s, activeSeatIndex:0, actionSeq:s.actionSeq+2});
      mock.resend();
      await settle(p,650);
      assert(await stickersOpen(p),id+' sticker closed on turn');
      await shot(p,'2c/'+id+'-stickers');
      await p.keyboard.press('Escape');
      await p.waitForFunction(() => ![...document.querySelectorAll('[data-qa="sticker-circle"]')].some(b => {
        const menu = b.closest('.kyoto-sticker-menu');
        return menu ? menu.classList.contains('is-open') : b.getBoundingClientRect().width > 0;
      }), null, {timeout:3000});
    } finally { await scene.page.context().close(); scene.room.table.dispose(); }
    console.log('ok',id);
  }
} finally { await browser.close(); }
